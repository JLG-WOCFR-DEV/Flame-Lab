use crate::controls::PROFILES;
use objc2::{AnyThread, rc::Retained};
use objc2_foundation::{NSString, NSUserDefaults, ns_string};

fn domain(name: &NSString) -> Option<Retained<NSUserDefaults>> {
    NSUserDefaults::initWithSuiteName(NSUserDefaults::alloc(), Some(name))
}

fn read(preferences: &NSUserDefaults) -> Option<&'static str> {
    let profile = preferences.stringForKey(ns_string!("render-profile-v1"))?;
    let profile = profile.to_string();
    PROFILES.iter().map(|(id, _)| *id).find(|id| *id == profile)
}

fn write(preferences: &NSUserDefaults, profile: &str) {
    // SAFETY: NSString is a property-list value accepted by NSUserDefaults.
    unsafe {
        preferences.setObject_forKey(
            Some(&NSString::from_str(profile)),
            ns_string!("render-profile-v1"),
        );
    }
}

pub fn profile() -> &'static str {
    domain(ns_string!("dev.flame-lab.gpui"))
        .and_then(|preferences| read(&preferences))
        .unwrap_or("balanced")
}

pub fn save_profile(profile: &str) {
    if let Some(preferences) = domain(ns_string!("dev.flame-lab.gpui")) {
        write(&preferences, profile);
    }
}

#[cfg(test)]
#[test]
fn profile_is_reopened_from_preferences_and_unknown_values_are_ignored() {
    let name = NSString::from_str(&format!("dev.flame-lab.gpui.test.{}", std::process::id()));
    let preferences = domain(&name).unwrap();
    preferences.removePersistentDomainForName(&name);
    assert_eq!(read(&preferences), None);
    write(&preferences, "detailed");
    let selected = read(&domain(&name).unwrap());
    write(&preferences, "inconnu");
    let unknown = read(&domain(&name).unwrap());
    preferences.removePersistentDomainForName(&name);
    assert_eq!(selected, Some("detailed"));
    assert_eq!(unknown, None);
}
