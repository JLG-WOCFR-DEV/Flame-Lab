//! Single-producer, single-consumer transport. Allocate the shared storage when
//! creating the endpoints; a callback only copies data or swaps slot indices.
use std::{
    cell::UnsafeCell,
    mem::MaybeUninit,
    sync::{
        Arc,
        atomic::{
            AtomicBool, AtomicUsize,
            Ordering::{AcqRel, Acquire, Relaxed, Release},
        },
    },
};

struct Ring<T, const N: usize> {
    slots: [UnsafeCell<MaybeUninit<T>>; N],
    write: AtomicUsize,
    read: AtomicUsize,
    closed: AtomicBool,
}

// SAFETY: the unique producer and consumer own non-overlapping slots. Publishing
// either cursor with Release hands off the newly filled or freed slots.
unsafe impl<T: Copy + Send, const N: usize> Sync for Ring<T, N> {}

pub(super) struct Producer<T, const N: usize>(Arc<Ring<T, N>>);
pub(super) struct Consumer<T, const N: usize>(Arc<Ring<T, N>>);

pub(super) fn ring<T: Copy + Send, const N: usize>() -> (Producer<T, N>, Consumer<T, N>) {
    assert!(N.is_power_of_two());
    let shared = Arc::new(Ring {
        slots: std::array::from_fn(|_| UnsafeCell::new(MaybeUninit::uninit())),
        write: AtomicUsize::new(0),
        read: AtomicUsize::new(0),
        closed: AtomicBool::new(false),
    });
    (Producer(shared.clone()), Consumer(shared))
}

impl<T: Copy, const N: usize> Producer<T, N> {
    pub fn push(&mut self, value: T) -> bool {
        let write = self.0.write.load(Relaxed);
        if write.wrapping_sub(self.0.read.load(Acquire)) == N {
            return false;
        }
        // SAFETY: this slot is free and the producer owns it until publication.
        unsafe { (*self.0.slots[write & (N - 1)].get()).write(value) };
        self.0.write.store(write.wrapping_add(1), Release);
        true
    }

    pub fn closed(&self) -> bool {
        self.0.closed.load(Acquire)
    }
}

impl<T: Copy, const N: usize> Consumer<T, N> {
    pub fn pop(&mut self) -> Option<T> {
        let read = self.0.read.load(Relaxed);
        if self.0.write.load(Acquire) == read {
            return None;
        }
        // SAFETY: publication initialized this slot and no writer can reuse it
        // until we release it. T is Copy, so retiring a slot runs no destructor.
        let value = unsafe { (*self.0.slots[read & (N - 1)].get()).assume_init_read() };
        self.0.read.store(read.wrapping_add(1), Release);
        Some(value)
    }

    pub fn closed(&self) -> bool {
        self.0.closed.load(Acquire)
    }
}

impl<T, const N: usize> Drop for Producer<T, N> {
    fn drop(&mut self) {
        self.0.closed.store(true, Release);
    }
}

impl<T, const N: usize> Drop for Consumer<T, N> {
    fn drop(&mut self) {
        self.0.closed.store(true, Release);
    }
}

const NEW: usize = 4;

struct Latest<T> {
    slots: [UnsafeCell<T>; 3],
    pending: AtomicUsize,
}

// SAFETY: each endpoint exclusively owns one slot, and only the atomic exchange
// can transfer the third slot between them. The endpoints require &mut to access
// their slot, so a borrow cannot survive an exchange.
unsafe impl<T: Send> Sync for Latest<T> {}

pub(super) struct Publish<T> {
    shared: Arc<Latest<T>>,
    slot: usize,
}

pub(super) struct Subscribe<T> {
    shared: Arc<Latest<T>>,
    slot: usize,
}

pub(super) fn latest<T: Send>(mut make: impl FnMut() -> T) -> (Publish<T>, Subscribe<T>) {
    let shared = Arc::new(Latest {
        slots: std::array::from_fn(|_| UnsafeCell::new(make())),
        pending: AtomicUsize::new(2),
    });
    (
        Publish {
            shared: shared.clone(),
            slot: 0,
        },
        Subscribe { shared, slot: 1 },
    )
}

impl<T> Publish<T> {
    pub fn send(&mut self, value: T) {
        *self.own() = value;
        self.slot = self.shared.pending.swap(self.slot | NEW, AcqRel) & !NEW;
    }

    fn own(&mut self) -> &mut T {
        // SAFETY: the producer owns this slot until its next send.
        unsafe { &mut *self.shared.slots[self.slot].get() }
    }

    pub fn reclaim(&mut self) -> bool
    where
        T: Default,
    {
        *self.own() = T::default();
        // A clean pending slot holds the consumer's previous value. Move it
        // back to the producer to run its destructor off the audio callback.
        let pending = self.shared.pending.load(Acquire);
        if pending & NEW == 0
            && self
                .shared
                .pending
                .compare_exchange(pending, self.slot, AcqRel, Acquire)
                .is_ok()
        {
            self.slot = pending;
            *self.own() = T::default();
            return true;
        }
        false
    }
}

impl<T> Subscribe<T> {
    pub fn read(&mut self) -> &mut T {
        if self.shared.pending.load(Acquire) & NEW != 0 {
            self.slot = self.shared.pending.swap(self.slot, AcqRel) & !NEW;
        }
        // SAFETY: the consumer owns this slot until its next read.
        unsafe { &mut *self.shared.slots[self.slot].get() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_fifo_while_full_and_across_cursor_wrap() {
        let (mut tx, mut rx) = ring::<u32, 8>();
        tx.0.write.store(usize::MAX - 3, Relaxed);
        tx.0.read.store(usize::MAX - 3, Relaxed);
        for batch in 0..10 {
            for i in 0..8 {
                assert!(tx.push(batch * 8 + i));
            }
            assert!(!tx.push(999));
            for i in 0..8 {
                assert_eq!(rx.pop(), Some(batch * 8 + i));
            }
            assert_eq!(rx.pop(), None);
        }
        drop(tx);
        assert!(rx.closed());
    }

    #[test]
    fn rings_exchange_ordered_data_across_threads() {
        let (mut tx, mut rx) = ring::<u32, 8>();
        std::thread::scope(|scope| {
            scope.spawn(move || {
                for i in 0..10_000 {
                    while !tx.push(i) {
                        std::thread::yield_now();
                    }
                }
            });
            for expected in 0..10_000 {
                let actual = loop {
                    if let Some(value) = rx.pop() {
                        break value;
                    }
                    std::thread::yield_now();
                };
                assert_eq!(actual, expected);
            }
        });
    }

    #[test]
    fn latest_replaces_pending_values_and_reclaims_consumed_values() {
        let (mut tx, mut rx) = latest(|| None);
        tx.send(Some(1));
        tx.send(Some(2));
        tx.reclaim();
        assert_eq!(*rx.read(), Some(2));
        tx.send(Some(3));
        assert_eq!(*rx.read(), Some(3));
        tx.reclaim();
        assert_eq!(*tx.own(), None);
        assert_eq!(*rx.read(), Some(3));
    }
}
