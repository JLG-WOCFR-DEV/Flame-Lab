#[test]
fn wgsl_modules_validate() {
    let common = include_str!("../shaders/common.wgsl");
    for (name, code) in [
        (
            "simulation",
            format!("{common}\n{}", include_str!("../shaders/sim.wgsl")),
        ),
        (
            "render",
            format!("{common}\n{}", include_str!("../shaders/render.wgsl")),
        ),
        (
            "multigrid",
            include_str!("../shaders/multigrid.wgsl").to_string(),
        ),
    ] {
        let module = naga::front::wgsl::parse_str(&code)
            .unwrap_or_else(|e| panic!("{name}: {}", e.emit_to_string(&code)));
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&module)
        .unwrap_or_else(|e| panic!("{name}: {}", e.emit_to_string(&code)));
    }
}
