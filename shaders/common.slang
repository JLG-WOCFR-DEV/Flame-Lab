#ifndef FLAME2D_COMMON_SLANG
#define FLAME2D_COMMON_SLANG

struct SimulationParams
{
    float4 grid;       // width, height, inverse width, inverse height
    float4 time;       // requested dt, elapsed, source velocity, target CFL
    float4 emitter;    // center x, width, fuel rate, source temperature
    float4 flow;       // buoyancy, vorticity confinement, wind, velocity dissipation
    float4 chemistry;  // burn rate, heat release, cooling, scalar dissipation
    float4 render;     // brightness, smoke absorption, debug view, smoke self-shadow
    float4 obstacleA;  // mode, center x, center y, primary size
    float4 obstacleB;  // aspect, angle radians, roundness, reserved
    float4 solver;     // V-cycles, pre-smooth, post-smooth, coarse smooth
    float4 numerics;   // maximum velocity, BFECC limiter, direct soot source, smoke turbulence
    float4 background; // linear RGB viewport background, reserved alpha
};

struct AdvectionPassParams
{
    float4 data;       // direction, axis (0=u, 1=v), reserved, reserved
};

float effectiveDt(Texture2D<float> cflMaximum, SimulationParams params)
{
    float maximum = cflMaximum.Load(int3(0, 0, 0));
    float scale = min(1.0, params.time.w / max(maximum * params.time.x, 1e-6));
    return params.time.x * scale;
}

// Face-centered solid test: average the two adjacent cell SDFs so diagonal
// walls are one cell thinner (OR of cells inflated obstacles into blocky walls).
bool faceSolidFromSdf(float a, float b)
{
    return 0.5 * (a + b) < 0.0;
}

#endif
