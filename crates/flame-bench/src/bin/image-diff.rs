//! Offline PNG comparison: no device, no browser and no image retouching.
use serde_json::json;
use std::{error::Error, fs, io::BufReader, path::Path};
type Image = (u32, u32, Vec<[u8; 3]>);
fn read(path: &Path) -> Result<Image, Box<dyn Error>> {
    let mut decoder = png::Decoder::new(BufReader::new(fs::File::open(path)?));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info()?;
    let mut data = vec![0; reader.output_buffer_size().ok_or("PNG too large")?];
    let info = reader.next_frame(&mut data)?;
    let stride = match info.color_type {
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        _ => return Err("Expected RGB/RGBA PNG".into()),
    };
    Ok((
        info.width,
        info.height,
        data[..info.buffer_size()]
            .chunks_exact(stride)
            .map(|p| [p[0], p[1], p[2]])
            .collect(),
    ))
}
fn hot(p: [u8; 3]) -> bool {
    let [r, g, b] = p.map(f64::from);
    0.2126 * r + 0.7152 * g + 0.0722 * b > 80.0 && r > b * 1.2
}
fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 4 {
        return Err("image-diff reference.png candidate.png output.json".into());
    }
    let (w, h, a) = read(Path::new(&args[1]))?;
    let (w2, h2, b) = read(Path::new(&args[2]))?;
    if (w, h) != (w2, h2) {
        return Err("Image sizes differ".into());
    }
    let mut absolute = 0.0;
    let mut squared = 0.0;
    let mut max = 0.0_f64;
    let mut union = 0;
    let mut union_error = 0.0;
    let mut intersection = 0;
    for (a, b) in a.iter().zip(&b) {
        let mut error = 0.0;
        for c in 0..3 {
            let d = (f64::from(a[c]) - f64::from(b[c])).abs();
            absolute += d;
            squared += d * d;
            max = max.max(d);
            error += d;
        }
        if hot(*a) || hot(*b) {
            union += 1;
            union_error += error;
        }
        if hot(*a) && hot(*b) {
            intersection += 1;
        }
    }
    let metrics = |pixels: &[[u8; 3]]| {
        let mut count = 0;
        let mut top = h;
        let mut bottom = 0;
        for (i, p) in pixels.iter().enumerate() {
            if hot(*p) {
                count += 1;
                let y = i as u32 / w;
                top = top.min(y);
                bottom = bottom.max(y);
            }
        }
        json!({"hotAreaPixels":count,"hotAreaFraction":f64::from(count)/f64::from(w*h),"topRow":top,"bottomRow":bottom,"heightPixels":bottom.saturating_sub(top)+1})
    };
    let result = json!({"reference":args[1],"candidate":args[2],"width":w,"height":h,"meanAbsoluteRgb255":absolute/f64::from(w*h*3),"meanAbsoluteNormalized":absolute/f64::from(w*h*3)/255.0,"rootMeanSquareRgb255":(squared/f64::from(w*h*3)).sqrt(),"maximumChannelDifference":max,"hotUnionMeanAbsoluteRgb255":union_error/f64::from((union*3).max(1)),"hotIntersectionOverUnion":f64::from(intersection)/f64::from(union.max(1)),"hotRule":"sRGB encoded luminance 0.2126 R+0.7152 G+0.0722 B >80/255 and R>1.2 B","referenceMetrics":metrics(&a),"candidateMetrics":metrics(&b)});
    fs::write(&args[3], serde_json::to_string_pretty(&result)?)?;
    println!("{}", serde_json::to_string_pretty(&result)?);
    Ok(())
}
