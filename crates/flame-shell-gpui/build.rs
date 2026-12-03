fn main() {
    println!("cargo:rerun-if-changed=assets/Info.plist");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        let root = std::env::var("CARGO_MANIFEST_DIR").unwrap();
        println!(
            "cargo:rustc-link-arg-bin=flame-shell-gpui=-Wl,-sectcreate,__TEXT,__info_plist,{root}/assets/Info.plist"
        );
    }
}
