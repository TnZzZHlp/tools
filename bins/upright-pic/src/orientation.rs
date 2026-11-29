use std::{
    fs,
    path::Path,
    sync::Arc,
};

use anyhow::{Context, Result, bail, ensure};
use image::{DynamicImage, Rgb, RgbImage, imageops, metadata::Orientation};
use tract_onnx::{prelude::*, tract_hir::infer::Factoid};

const PP_LCNET_MODEL: &[u8] = include_bytes!("../assets/pp-lcnet-doc-ori.onnx");
const DOCTR_MODEL: &[u8] = include_bytes!("../assets/doctr-page-ori.onnx");

const PP_LCNET_SIDE: usize = 224;
const PP_LCNET_MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const PP_LCNET_STD: [f32; 3] = [0.229, 0.224, 0.225];

const DOCTR_SIDE: usize = 512;
const DOCTR_MEAN: [f32; 3] = [0.694, 0.695, 0.693];
const DOCTR_STD: [f32; 3] = [0.299, 0.296, 0.301];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModelKind {
    PpLcnet,
    Doctr,
    Ensemble,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    Auto,
    Portrait,
    Landscape,
}

pub enum Decision {
    Upright(f32),
    Rotate { quarter_turns: u8, score: f32 },
    Uncertain { score: f32, reason: &'static str },
}

pub enum Classifier {
    Single(ModelRunner),
    Ensemble {
        pp_lcnet: ModelRunner,
        doctr: ModelRunner,
    },
}

#[derive(Clone, Copy)]
enum Sampling {
    CenterAndEdges,
    FullPagePad,
}

#[derive(Clone, Copy)]
struct ModelSpec {
    side: usize,
    mean: [f32; 3],
    std: [f32; 3],
    sampling: Sampling,
    /// Maps raw output index -> canonical clockwise-rotated label (0=0°, 1=90°, 2=180°, 3=270°).
    label_map: [usize; 4],
}

const PP_LCNET_SPEC: ModelSpec = ModelSpec {
    side: PP_LCNET_SIDE,
    mean: PP_LCNET_MEAN,
    std: PP_LCNET_STD,
    sampling: Sampling::CenterAndEdges,
    label_map: [0, 1, 2, 3],
};

// docTR config classes: [0, -90, 180, 90].
// Verified against rotated document renders in unit tests.
const DOCTR_SPEC: ModelSpec = ModelSpec {
    side: DOCTR_SIDE,
    mean: DOCTR_MEAN,
    std: DOCTR_STD,
    sampling: Sampling::FullPagePad,
    label_map: [0, 3, 2, 1],
};

pub struct ModelRunner {
    model: Arc<TypedRunnableModel>,
    spec: ModelSpec,
}

impl ModelRunner {
    fn from_bytes(bytes: &[u8], mut spec: ModelSpec) -> Result<Self> {
        let mut reader = bytes;
        let parsed = tract_onnx::onnx().model_for_read(&mut reader)?;
        if let Some(side) = infer_square_input_side(&parsed) {
            spec.side = side;
        }
        let model = parsed
            .with_input_fact(0, f32::fact([1, 3, spec.side, spec.side]).into())?
            .into_optimized()?
            .into_runnable()?;
        Ok(Self { model, spec })
    }

    fn prepare_views(&self, image: &DynamicImage, exif: Orientation) -> Vec<(DynamicImage, f32)> {
        let mut views = match self.spec.sampling {
            Sampling::CenterAndEdges => sample_center_and_edges(image, self.spec.side as u32),
            Sampling::FullPagePad => vec![(sample_full_page_pad(image, self.spec.side as u32), 1.0)],
        };
        for (view, _) in &mut views {
            view.apply_orientation(exif);
        }
        views
    }

    fn predict_views(&self, views: &[(DynamicImage, f32)]) -> Result<[f32; 4]> {
        let mut combined = [0.0f32; 4];
        let mut total_weight = 0.0f32;
        for (view, weight) in views {
            let probs = self.predict_one(view)?;
            for (acc, prob) in combined.iter_mut().zip(probs) {
                *acc += prob * *weight;
            }
            total_weight += *weight;
        }
        if total_weight > 0.0 {
            for value in &mut combined {
                *value /= total_weight;
            }
        }
        Ok(combined)
    }

    fn predict_one(&self, sample: &DynamicImage) -> Result<[f32; 4]> {
        let side = self.spec.side;
        let mut input = vec![0.0f32; 3 * side * side];
        let rgba = sample.to_rgba8();
        for (i, &image::Rgba([r, g, b, a])) in rgba.pixels().enumerate() {
            let alpha = f32::from(a) / 255.0;
            for (ch, value) in [r, g, b].into_iter().enumerate() {
                let value = f32::from(value) / 255.0 * alpha + (1.0 - alpha);
                input[ch * side * side + i] = (value - self.spec.mean[ch]) / self.spec.std[ch];
            }
        }
        let input = Tensor::from_shape(&[1, 3, side, side], &input)?;
        let output = self.model.run(tvec!(input.into_tvalue()))?;
        let scores = output[0].to_plain_array_view::<f32>()?;
        let raw: Vec<f32> = scores.iter().copied().collect();
        let probs = normalize_probabilities(&raw)?;
        let mut canonical = [0.0f32; 4];
        for (raw_idx, &canonical_idx) in self.spec.label_map.iter().enumerate() {
            canonical[canonical_idx] = probs[raw_idx];
        }
        Ok(canonical)
    }
}

impl Classifier {
    pub fn load(kind: ModelKind, custom_path: Option<&Path>) -> Result<Self> {
        if let Some(path) = custom_path {
            ensure!(
                kind != ModelKind::Ensemble,
                "--model-path cannot be combined with --model ensemble; select pp-lcnet or doctr as the preprocessing profile"
            );
            let bytes = fs::read(path)
                .with_context(|| format!("could not read custom ONNX model at {}", path.display()))?;
            let spec = match kind {
                ModelKind::PpLcnet => PP_LCNET_SPEC,
                ModelKind::Doctr => DOCTR_SPEC,
                ModelKind::Ensemble => unreachable!(),
            };
            return Ok(Self::Single(ModelRunner::from_bytes(&bytes, spec)?));
        }

        match kind {
            ModelKind::PpLcnet => Ok(Self::Single(ModelRunner::from_bytes(
                PP_LCNET_MODEL,
                PP_LCNET_SPEC,
            )?)),
            ModelKind::Doctr => Ok(Self::Single(ModelRunner::from_bytes(
                DOCTR_MODEL,
                DOCTR_SPEC,
            )?)),
            ModelKind::Ensemble => Ok(Self::Ensemble {
                pp_lcnet: ModelRunner::from_bytes(PP_LCNET_MODEL, PP_LCNET_SPEC)?,
                doctr: ModelRunner::from_bytes(DOCTR_MODEL, DOCTR_SPEC)?,
            }),
        }
    }

    pub fn classify(
        &self,
        image: &DynamicImage,
        exif: Orientation,
        threshold: f32,
        layout: Layout,
    ) -> Result<Decision> {
        let (oriented_w, oriented_h) = oriented_dimensions(image.width(), image.height(), exif);
        let initial_mask = allowed_labels(oriented_w, oriented_h, layout);
        let mut state = self.prepare_state(image, exif);

        let initial_probs = self.predict_state(&state)?;
        if let Some(decision) = self.try_decide(
            &mut state,
            initial_probs,
            initial_mask,
            oriented_w,
            oriented_h,
            threshold,
            layout,
        )? {
            return Ok(decision);
        }

        // Fast path was uncertain or failed the upright check; run 4-way rotation-equivariant TTA
        // to cancel single-angle bias on sparse pages (e.g., math answer sheets with large blank boxes).
        let mut tta_state = self.prepare_state(image, exif);
        let tta_probs = self.predict_tta(&mut tta_state)?;
        let Some(tta_result) = select_prediction(tta_probs, initial_mask) else {
            return Ok(Decision::Uncertain {
                score: max_prob(tta_probs),
                reason: "model probabilities disagree with the requested layout",
            });
        };
        if !tta_result.reliable(threshold) {
            return Ok(Decision::Uncertain {
                score: tta_result.score,
                reason: "low model confidence or small lead",
            });
        }
        if tta_result.label == 0 {
            return Ok(Decision::Upright(tta_result.score));
        }

        let quarter_turns = 4 - tta_result.label;
        let mut check_state = self.prepare_state(image, exif);
        rotate_state(&mut check_state, clockwise(quarter_turns));
        let (rotated_w, rotated_h) = if quarter_turns % 2 == 1 {
            (oriented_h, oriented_w)
        } else {
            (oriented_w, oriented_h)
        };
        let check_mask = allowed_labels(rotated_w, rotated_h, layout);
        let check_probs = self.predict_state(&check_state)?;
        let Some(check) = select_prediction(check_probs, check_mask) else {
            return Ok(Decision::Uncertain {
                score: tta_result.score,
                reason: "rotated preview disagreed with the requested layout",
            });
        };
        if check.label != 0 || !check.reliable(threshold) {
            return Ok(Decision::Uncertain {
                score: tta_result.score,
                reason: "rotated preview did not pass the upright check",
            });
        }
        Ok(Decision::Rotate {
            quarter_turns,
            score: tta_result.score.min(check.score),
        })
    }

    #[allow(clippy::too_many_arguments)]
    fn try_decide(
        &self,
        state: &mut EvalState,
        probs: [f32; 4],
        initial_mask: [bool; 4],
        oriented_w: u32,
        oriented_h: u32,
        threshold: f32,
        layout: Layout,
    ) -> Result<Option<Decision>> {
        let Some(result) = select_prediction(probs, initial_mask) else {
            return Ok(None);
        };
        if !result.reliable(threshold) {
            return Ok(None);
        }
        if result.label == 0 {
            return Ok(Some(Decision::Upright(result.score)));
        }

        let quarter_turns = 4 - result.label;
        rotate_state(state, clockwise(quarter_turns));
        let (rotated_w, rotated_h) = if quarter_turns % 2 == 1 {
            (oriented_h, oriented_w)
        } else {
            (oriented_w, oriented_h)
        };
        let check_mask = allowed_labels(rotated_w, rotated_h, layout);
        let check_probs = self.predict_state(state)?;
        let Some(check) = select_prediction(check_probs, check_mask) else {
            return Ok(None);
        };
        if check.label != 0 || !check.reliable(threshold) {
            return Ok(None);
        }
        Ok(Some(Decision::Rotate {
            quarter_turns,
            score: result.score.min(check.score),
        }))
    }

    fn predict_tta(&self, state: &mut EvalState) -> Result<[f32; 4]> {
        let mut acc = [0.0f32; 4];
        for turns in 0..4usize {
            if turns > 0 {
                rotate_state(state, clockwise(1));
            }
            let probs = self.predict_state(state)?;
            for (rotated_label, prob) in probs.into_iter().enumerate() {
                let original_label = (rotated_label + 4 - turns) % 4;
                acc[original_label] += prob * 0.25;
            }
        }
        Ok(acc)
    }

    fn prepare_state(&self, image: &DynamicImage, exif: Orientation) -> EvalState {
        match self {
            Self::Single(runner) => EvalState::Single(runner.prepare_views(image, exif)),
            Self::Ensemble { pp_lcnet, doctr } => EvalState::Ensemble {
                pp_views: pp_lcnet.prepare_views(image, exif),
                doctr_views: doctr.prepare_views(image, exif),
            },
        }
    }

    fn predict_state(&self, state: &EvalState) -> Result<[f32; 4]> {
        match (self, state) {
            (Self::Single(runner), EvalState::Single(views)) => runner.predict_views(views),
            (
                Self::Ensemble { pp_lcnet, doctr },
                EvalState::Ensemble {
                    pp_views,
                    doctr_views,
                },
            ) => {
                let p_doctr = doctr.predict_views(doctr_views)?;
                let p_pp = pp_lcnet.predict_views(pp_views)?;
                Ok(fuse_probabilities(p_doctr, p_pp))
            }
            _ => bail!("internal classifier state mismatch"),
        }
    }
}

enum EvalState {
    Single(Vec<(DynamicImage, f32)>),
    Ensemble {
        pp_views: Vec<(DynamicImage, f32)>,
        doctr_views: Vec<(DynamicImage, f32)>,
    },
}

fn rotate_state(state: &mut EvalState, orientation: Orientation) {
    match state {
        EvalState::Single(views) => {
            for (view, _) in views {
                view.apply_orientation(orientation);
            }
        }
        EvalState::Ensemble {
            pp_views,
            doctr_views,
        } => {
            for (view, _) in pp_views {
                view.apply_orientation(orientation);
            }
            for (view, _) in doctr_views {
                view.apply_orientation(orientation);
            }
        }
    }
}

fn fuse_probabilities(p_doctr: [f32; 4], p_pp: [f32; 4]) -> [f32; 4] {
    // Confidence-weighted average with slight preference for the 512px full-page docTR view.
    let w_doctr = 0.55 * (0.25 + confidence_lead(p_doctr));
    let w_pp = 0.45 * (0.25 + confidence_lead(p_pp));
    let denom = w_doctr + w_pp;
    let mut fused = [0.0f32; 4];
    for i in 0..4 {
        fused[i] = (p_doctr[i] * w_doctr + p_pp[i] * w_pp) / denom;
    }
    fused
}

fn confidence_lead(probs: [f32; 4]) -> f32 {
    let mut sorted = probs;
    sorted.sort_unstable_by(|a, b| b.total_cmp(a));
    (sorted[0] - sorted[1]).max(0.0)
}

fn infer_square_input_side(model: &InferenceModel) -> Option<usize> {
    let fact = model.input_fact(0).ok()?;
    let dims: Vec<_> = fact.shape.dims().collect();
    if dims.len() != 4 {
        return None;
    }
    let h = usize::try_from(dims[2].concretize()?.to_i64().ok()?).ok()?;
    let w = usize::try_from(dims[3].concretize()?.to_i64().ok()?).ok()?;
    if h == w && h >= 64 { Some(h) } else { None }
}

fn normalize_probabilities(raw: &[f32]) -> Result<[f32; 4]> {
    ensure!(
        raw.len() == 4 && raw.iter().all(|score| score.is_finite()),
        "invalid direction probabilities from model"
    );
    let sum: f32 = raw.iter().sum();
    if raw.iter().all(|&score| (0.0..=1.0).contains(&score)) && (0.98..=1.02).contains(&sum) {
        return Ok([raw[0] / sum, raw[1] / sum, raw[2] / sum, raw[3] / sum]);
    }
    let max = raw.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let mut exps = [0.0f32; 4];
    let mut exp_sum = 0.0f32;
    for (dst, &val) in exps.iter_mut().zip(raw) {
        let e = (val - max).exp();
        *dst = e;
        exp_sum += e;
    }
    ensure!(exp_sum.is_finite() && exp_sum > 0.0, "invalid logits from model");
    for dst in &mut exps {
        *dst /= exp_sum;
    }
    Ok(exps)
}

fn oriented_dimensions(width: u32, height: u32, exif: Orientation) -> (u32, u32) {
    use Orientation::*;
    match exif {
        Rotate90 | Rotate270 | Rotate90FlipH | Rotate270FlipH => (height, width),
        _ => (width, height),
    }
}

fn allowed_labels(width: u32, height: u32, layout: Layout) -> [bool; 4] {
    match layout {
        Layout::Auto => [true; 4],
        Layout::Portrait => {
            if height >= width {
                [true, false, true, false]
            } else {
                [false, true, false, true]
            }
        }
        Layout::Landscape => {
            if width >= height {
                [true, false, true, false]
            } else {
                [false, true, false, true]
            }
        }
    }
}

fn max_prob(probs: [f32; 4]) -> f32 {
    probs.into_iter().fold(0.0f32, f32::max)
}

fn select_prediction(probs: [f32; 4], mask: [bool; 4]) -> Option<Prediction> {
    let mut legal_sum = 0.0f32;
    let mut masked = [0.0f32; 4];
    for i in 0..4 {
        if mask[i] {
            masked[i] = probs[i];
            legal_sum += probs[i];
        }
    }
    if legal_sum < 0.05 {
        return None;
    }
    let mut ranked: Vec<(usize, f32)> = (0..4)
        .filter(|&i| mask[i])
        .map(|i| (i, masked[i] / legal_sum))
        .collect();
    ranked.sort_unstable_by(|a, b| b.1.total_cmp(&a.1));
    let lead = if ranked.len() > 1 {
        ranked[0].1 - ranked[1].1
    } else {
        ranked[0].1
    };
    Some(Prediction {
        label: ranked[0].0 as u8,
        score: ranked[0].1,
        lead,
    })
}

fn sample_center_and_edges(image: &DynamicImage, size: u32) -> Vec<(DynamicImage, f32)> {
    let (width, height) = (image.width(), image.height());
    let side = (width.min(height) * 7 / 8).max(1);
    let center_x = (width - side) / 2;
    let center_y = (height - side) / 2;
    let center = crop_and_resize_square(image, center_x, center_y, side, size);

    let long_side = width.max(height);
    let short_side = width.min(height).max(1);
    if long_side * 100 < short_side * 115 {
        return vec![(center, 1.0)];
    }

    let margin = (long_side * 3 / 100).min((long_side - side) / 2);
    let (first_xy, last_xy) = if height >= width {
        ((center_x, margin), (center_x, height - side - margin))
    } else {
        ((margin, center_y), (width - side - margin, center_y))
    };

    let first = crop_and_resize_square(image, first_xy.0, first_xy.1, side, size);
    let last = crop_and_resize_square(image, last_xy.0, last_xy.1, side, size);

    // Weight crops by edge/ink activity so dense header/question regions outweigh blank answer boxes.
    let w_center = 0.25 + ink_activity(&center);
    let w_first = 0.25 + ink_activity(&first);
    let w_last = 0.25 + ink_activity(&last);
    vec![(center, w_center), (first, w_first), (last, w_last)]
}

fn ink_activity(image: &DynamicImage) -> f32 {
    let gray = image.to_luma8();
    let (w, h) = (gray.width() as usize, gray.height() as usize);
    if w < 2 || h < 2 {
        return 0.0;
    }
    let raw = gray.as_raw();
    let mut diff_sum = 0u64;
    let mut count = 0u64;
    for y in (0..h - 1).step_by(2) {
        let row = y * w;
        let next_row = (y + 1) * w;
        for x in (0..w - 1).step_by(2) {
            let p = i32::from(raw[row + x]);
            let right = i32::from(raw[row + x + 1]);
            let down = i32::from(raw[next_row + x]);
            diff_sum += (p - right).unsigned_abs() as u64 + (p - down).unsigned_abs() as u64;
            count += 2;
        }
    }
    if count == 0 {
        0.0
    } else {
        (diff_sum as f32 / count as f32) / 255.0
    }
}

fn sample_full_page_pad(image: &DynamicImage, size: u32) -> DynamicImage {
    let (width, height) = (image.width().max(1), image.height().max(1));
    let scale = size as f32 / width.max(height) as f32;
    let new_w = ((width as f32 * scale).round() as u32).clamp(1, size);
    let new_h = ((height as f32 * scale).round() as u32).clamp(1, size);
    let resized = image.resize_exact(new_w, new_h, imageops::FilterType::Triangle).to_rgb8();
    let mut canvas = RgbImage::from_pixel(size, size, Rgb([255, 255, 255]));
    let offset_x = i64::from((size - new_w) / 2);
    let offset_y = i64::from((size - new_h) / 2);
    imageops::replace(&mut canvas, &resized, offset_x, offset_y);
    DynamicImage::ImageRgb8(canvas)
}

fn crop_and_resize_square(
    image: &DynamicImage,
    x: u32,
    y: u32,
    side: u32,
    size: u32,
) -> DynamicImage {
    use DynamicImage::*;
    let filter = imageops::FilterType::Triangle;
    macro_rules! resize_view {
        ($pixels:expr, $variant:ident) => {
            $variant(imageops::resize(
                &*imageops::crop_imm($pixels, x, y, side, side),
                size,
                size,
                filter,
            ))
        };
    }
    match image {
        ImageLuma8(pixels) => resize_view!(pixels, ImageLuma8),
        ImageLumaA8(pixels) => resize_view!(pixels, ImageLumaA8),
        ImageRgb8(pixels) if side != size => {
            ImageRgb8(crate::resize::rgb_triangle_crop(pixels, x, y, side, size))
        }
        ImageRgb8(pixels) => resize_view!(pixels, ImageRgb8),
        ImageRgba8(pixels) => resize_view!(pixels, ImageRgba8),
        ImageLuma16(pixels) => resize_view!(pixels, ImageLuma16),
        ImageLumaA16(pixels) => resize_view!(pixels, ImageLumaA16),
        ImageRgb16(pixels) => resize_view!(pixels, ImageRgb16),
        ImageRgba16(pixels) => resize_view!(pixels, ImageRgba16),
        ImageRgb32F(pixels) => resize_view!(pixels, ImageRgb32F),
        ImageRgba32F(pixels) => resize_view!(pixels, ImageRgba32F),
        _ => image
            .crop_imm(x, y, side, side)
            .resize_exact(size, size, filter),
    }
}

struct Prediction {
    label: u8,
    score: f32,
    lead: f32,
}

impl Prediction {
    fn reliable(&self, threshold: f32) -> bool {
        self.score >= threshold && self.lead >= 0.20
    }
}

pub fn clockwise(turns: u8) -> Orientation {
    [
        Orientation::NoTransforms,
        Orientation::Rotate90,
        Orientation::Rotate180,
        Orientation::Rotate270,
    ][usize::from(turns % 4)]
}

pub fn compose(exif: Orientation, turns: u8) -> Orientation {
    use Orientation::*;
    let (rotation, flipped) = match exif {
        NoTransforms => (0, false),
        Rotate90 => (1, false),
        Rotate180 => (2, false),
        Rotate270 => (3, false),
        FlipHorizontal => (0, true),
        Rotate90FlipH => (1, true),
        FlipVertical => (2, true),
        Rotate270FlipH => (3, true),
    };
    if flipped {
        [FlipHorizontal, Rotate90FlipH, FlipVertical, Rotate270FlipH]
            [usize::from((rotation + 4 - turns) % 4)]
    } else {
        clockwise(rotation + turns)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{GrayImage, Luma, Rgb, RgbImage};

    #[test]
    fn borrowed_sample_matches_owned_crop() {
        for (width, height) in [(1, 1), (151, 193), (256, 301), (701, 483), (2560, 3584)] {
            let image = DynamicImage::ImageRgb8(RgbImage::from_fn(width, height, |x, y| {
                Rgb([x as u8, y as u8, (x ^ y) as u8])
            }));
            let side = (width.min(height) * 7 / 8).max(1);
            let x = (width - side) / 2;
            let y = (height - side) / 2;
            let expected = image
                .crop_imm(x, y, side, side)
                .resize_exact(
                    PP_LCNET_SIDE as u32,
                    PP_LCNET_SIDE as u32,
                    imageops::FilterType::Triangle,
                );
            assert_eq!(
                crop_and_resize_square(&image, x, y, side, PP_LCNET_SIDE as u32),
                expected,
                "{width}x{height}"
            );
        }
    }

    #[test]
    fn composed_transform_matches_exif_then_rotation() {
        let original =
            DynamicImage::ImageLuma8(GrayImage::from_fn(3, 2, |x, y| Luma([(x + 3 * y) as u8])));
        for tag in 1..=8 {
            let exif = Orientation::from_exif(tag).unwrap();
            for turns in 0..4 {
                let mut expected = original.clone();
                expected.apply_orientation(exif);
                expected.apply_orientation(clockwise(turns));
                let mut actual = original.clone();
                actual.apply_orientation(compose(exif, turns));
                assert_eq!(actual, expected, "EXIF {tag}, turns {turns}");
            }
        }
    }

    #[test]
    fn portrait_layout_masks_impossible_orientations() {
        // Portrait image (h > w): only 0° (idx 0) and 180° (idx 2) are valid.
        let mask = allowed_labels(1000, 1414, Layout::Portrait);
        assert_eq!(mask, [true, false, true, false]);
        let pred = select_prediction([0.35, 0.55, 0.02, 0.08], mask).unwrap();
        assert_eq!(pred.label, 0);
        assert!(pred.score > 0.94);

        // Rotated 90° portrait image (w > h): only 90° (idx 1) and 270° (idx 3) are valid.
        let mask = allowed_labels(1414, 1000, Layout::Portrait);
        assert_eq!(mask, [false, true, false, true]);
        let pred = select_prediction([0.10, 0.05, 0.05, 0.80], mask).unwrap();
        assert_eq!(pred.label, 3);
        assert!(pred.score > 0.94);
    }

    #[test]
    fn softmax_normalizes_raw_logits_and_preserves_probs() {
        let probs = normalize_probabilities(&[0.9, 0.05, 0.03, 0.02]).unwrap();
        assert!((probs[0] - 0.9).abs() < 1e-5);

        let logits = normalize_probabilities(&[5.0, -1.0, 0.0, -2.0]).unwrap();
        let sum: f32 = logits.iter().sum();
        assert!((sum - 1.0).abs() < 1e-5);
        assert!(logits[0] > 0.98);
    }

    #[test]
    fn all_builtin_models_load() {
        Classifier::load(ModelKind::PpLcnet, None).unwrap();
        Classifier::load(ModelKind::Doctr, None).unwrap();
        Classifier::load(ModelKind::Ensemble, None).unwrap();
    }
}
