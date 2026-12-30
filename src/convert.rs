//! Shelf conversions run on a blocking worker, one image or PDF page at a time.
use super::*;
use image::{DynamicImage, ImageFormat, codecs::jpeg::JpegEncoder};
use std::io::{BufWriter, Seek, Write};
use tempfile::NamedTempFile;
use windows::{
    Data::Pdf::{PdfDocument, PdfPageRenderOptions},
    Graphics::Imaging::BitmapEncoder,
    Storage::{
        StorageFile,
        Streams::{DataReader, InMemoryRandomAccessStream},
    },
    Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize},
    core::HSTRING,
};

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Png,
    Jpg,
    Webp,
    Bmp,
    Pdf,
}

impl Format {
    fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpg => "jpg",
            Self::Webp => "webp",
            Self::Bmp => "bmp",
            Self::Pdf => "pdf",
        }
    }
}

fn pdf(p: &Path) -> bool {
    p.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
}

fn stem(p: &Path) -> String {
    p.file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

// JPEG has no alpha channel. Composite transparent pixels on white.
fn jpeg(img: DynamicImage, writer: impl Write) -> Res<()> {
    let rgb = if img.color().has_alpha() {
        let mut pixels = img.into_rgba8();
        for p in pixels.pixels_mut() {
            let a = p[3] as u32;
            for v in &mut p.0[..3] {
                *v = (255 - ((255 - *v as u32) * a + 127) / 255) as u8;
            }
        }
        DynamicImage::ImageRgba8(pixels).into_rgb8()
    } else {
        img.into_rgb8()
    };
    JpegEncoder::new_with_quality(writer, 92)
        .encode_image(&rgb)
        .map_err(err)
}

fn encode(img: DynamicImage, format: Format, file: &mut fs::File) -> Res<()> {
    let mut out = BufWriter::new(file);
    match format {
        Format::Jpg => jpeg(img, &mut out)?,
        Format::Png => img.write_to(&mut out, ImageFormat::Png).map_err(err)?,
        Format::Webp => img.write_to(&mut out, ImageFormat::WebP).map_err(err)?,
        Format::Bmp => img.write_to(&mut out, ImageFormat::Bmp).map_err(err)?,
        Format::Pdf => return Err("Choose images to make a PDF".into()),
    }
    out.flush().map_err(err)
}

// One JPEG XObject per page. Write pages directly to disk and keep only the
// cross-reference offsets in memory. User-provided strings never enter PDF syntax.
fn images_to_pdf(paths: &[PathBuf], file: &mut fs::File) -> Res<()> {
    let mut out = BufWriter::new(file);
    let mut offsets = vec![];
    let mut object = |out: &mut BufWriter<&mut fs::File>| -> io::Result<()> {
        offsets.push(out.stream_position()?);
        writeln!(out, "{} 0 obj", offsets.len())
    };
    out.write_all(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        .map_err(err)?;
    object(&mut out).map_err(err)?;
    writeln!(out, "<< /Type /Catalog /Pages 2 0 R >>\nendobj").map_err(err)?;
    object(&mut out).map_err(err)?;
    let kids: String = (0..paths.len())
        .map(|i| format!("{} 0 R ", 3 + 3 * i))
        .collect();
    writeln!(
        out,
        "<< /Type /Pages /Count {} /Kids [{kids}] >>\nendobj",
        paths.len()
    )
    .map_err(err)?;
    for (i, path) in paths.iter().enumerate() {
        let img = shots::upright(path).map_err(|e| format!("{}: {e}", stem(path)))?;
        let (w, h) = (img.width(), img.height());
        let scale = (14400. / w.max(h) as f64).min(0.75); // 96 dpi, up to the PDF page size limit
        let (pw, ph) = (w as f64 * scale, h as f64 * scale);
        let mut bytes = Vec::new();
        jpeg(img, &mut bytes)?;
        let image_id = 4 + i * 3;
        object(&mut out).map_err(err)?;
        writeln!(out, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pw} {ph}] /Resources << /XObject << /Im {image_id} 0 R >> >> /Contents {} 0 R >>\nendobj", image_id + 1).map_err(err)?;
        object(&mut out).map_err(err)?;
        writeln!(out, "<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream", bytes.len()).map_err(err)?;
        out.write_all(&bytes).map_err(err)?;
        writeln!(out, "\nendstream\nendobj").map_err(err)?;
        object(&mut out).map_err(err)?;
        let draw = format!("q {pw} 0 0 {ph} 0 0 cm /Im Do Q");
        writeln!(
            out,
            "<< /Length {} >>\nstream\n{draw}\nendstream\nendobj",
            draw.len()
        )
        .map_err(err)?;
    }
    let start = out.stream_position().map_err(err)?;
    let size = offsets.len() + 1;
    writeln!(out, "xref\n0 {size}\n0000000000 65535 f ").map_err(err)?;
    for pos in offsets {
        writeln!(out, "{pos:010} 00000 n ").map_err(err)?;
    }
    writeln!(
        out,
        "trailer\n<< /Root 1 0 R /Size {size} >>\nstartxref\n{start}\n%%EOF"
    )
    .map_err(err)?;
    out.flush().map_err(err)
}

fn render_page(doc: &PdfDocument, index: u32) -> windows::core::Result<Vec<u8>> {
    let page = doc.GetPage(index)?;
    let size = page.Size()?;
    let opts = PdfPageRenderOptions::new()?;
    let scale = (4096. / size.Width.max(size.Height)).min(2.);
    opts.SetDestinationWidth((size.Width * scale).round().max(1.) as u32)?;
    opts.SetDestinationHeight((size.Height * scale).round().max(1.) as u32)?;
    opts.SetIsIgnoringHighContrast(true)?;
    opts.SetBitmapEncoderId(BitmapEncoder::PngEncoderId()?)?;
    let stream = InMemoryRandomAccessStream::new()?;
    page.RenderWithOptionsToStreamAsync(&stream, &opts)?.get()?;
    page.Close()?;
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    let mut bytes = vec![0; stream.Size()? as usize];
    reader.LoadAsync(bytes.len() as u32)?.get()?;
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

fn convert(paths: &[PathBuf], dir: &Path, format: Format, all_pages: bool) -> Res<Vec<PathBuf>> {
    if paths.is_empty()
        || paths
            .iter()
            .any(|p| !p.is_file() || !(is_image(p) || (pdf(p) && format != Format::Pdf)))
    {
        return Err("Select images or PDFs. Only images can be combined into a PDF.".into());
    }
    fs::create_dir_all(dir).map_err(err)?;
    // Stage the whole batch first. A bad input shouldn't leave incomplete files in Downloads.
    let stage = || NamedTempFile::new_in(dir).map_err(err);
    let mut outputs = Vec::new();
    if format == Format::Pdf {
        let mut temp = stage()?;
        images_to_pdf(paths, temp.as_file_mut())?;
        outputs.push((format!("{}.pdf", stem(&paths[0])), temp.into_temp_path()));
    } else {
        let ext = format.extension();
        for p in paths {
            let base = stem(p);
            if pdf(p) {
                let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(p.as_os_str()))
                    .and_then(|op| op.get())
                    .map_err(err)?;
                let doc = PdfDocument::LoadFromFileAsync(&file)
                    .and_then(|op| op.get())
                    .map_err(|e| {
                        format!("Couldn't open {base}.pdf. Check that it isn't locked. {e}")
                    })?;
                let count = doc.PageCount().map_err(err)?;
                if count == 0 || (all_pages && count > 100) {
                    return Err("Choose the first page or a PDF with 1–100 pages.".into());
                }
                for i in 0..if all_pages { count } else { 1 } {
                    let mut temp = stage()?;
                    let png = render_page(&doc, i).map_err(err)?;
                    if format == Format::Png {
                        temp.write_all(&png).map_err(err)?;
                    } else {
                        let img = image::load_from_memory_with_format(&png, ImageFormat::Png)
                            .map_err(err)?;
                        encode(img, format, temp.as_file_mut())?;
                    }
                    outputs.push((
                        format!("{base} - page {}.{ext}", i + 1),
                        temp.into_temp_path(),
                    ));
                }
            } else {
                let mut temp = stage()?;
                let img = shots::upright(p).map_err(|e| format!("{base}: {e}"))?;
                encode(img, format, temp.as_file_mut())?;
                outputs.push((format!("{base}.{ext}"), temp.into_temp_path()));
            }
        }
    }
    outputs
        .into_iter()
        .map(|(name, temp)| {
            let path = unique_path(dir, &name);
            temp.persist_noclobber(&path).map_err(err)?;
            Ok(path)
        })
        .collect()
}

#[tauri::command]
pub async fn shelf_convert(
    app: AppHandle,
    ids: Vec<u64>,
    format: Format,
    all_pages: bool,
) -> Res<Vec<u64>> {
    let dir = app.path().download_dir().map_err(err)?;
    let handle = app.clone();
    let mut outputs = tauri::async_runtime::spawn_blocking(move || {
        let files = shelf::paths(&handle, &ids)?;
        if files.len() != ids.len() {
            return Err("Some selected files are missing. Check your selection.".into());
        }
        let initialized =
            files.iter().any(|p| pdf(p)) && unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok();
        let result = convert(&files, &dir, format, all_pages);
        if initialized {
            unsafe { RoUninitialize() };
        }
        result
    })
    .await
    .map_err(err)??;
    outputs.reverse(); // shelf_add inserts at the front
    let wanted: std::collections::HashSet<_> = outputs
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    let list = shelf::shelf_add(app, outputs).await?;
    Ok(list
        .iter()
        .filter(|i| wanted.contains(&i.path))
        .map(|i| i.id)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(dir: &Path, name: &str, width: u32) -> PathBuf {
        let path = dir.join(name);
        image::RgbaImage::from_pixel(width, 40, image::Rgba([0, 0, 0, 0]))
            .save(&path)
            .unwrap();
        path
    }

    #[test]
    fn copies_preserve_originals_and_handle_transparency() {
        let root = tempfile::tempdir().unwrap();
        let src = picture(root.path(), "original.png", 80);
        let original = fs::read(&src).unwrap();
        for format in [Format::Jpg, Format::Png, Format::Bmp, Format::Webp] {
            let out = convert(std::slice::from_ref(&src), root.path(), format, false).unwrap();
            assert_ne!(src, out[0]);
            let img = image::open(&out[0]).unwrap();
            assert_eq!(img.width(), 80);
            if format == Format::Jpg {
                assert_eq!(img.to_rgb8().get_pixel(0, 0).0, [255; 3]);
            }
        }
        assert_eq!(fs::read(src).unwrap(), original);
    }

    #[test]
    fn failed_decode_drops_staged_files() {
        let root = tempfile::tempdir().unwrap();
        let src = picture(root.path(), "first.png", 80);
        let bad = root.path().join("bad.png");
        fs::write(&bad, b"oops").unwrap();
        assert!(convert(&[src, bad], root.path(), Format::Jpg, false).is_err());
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 2);
    }

    #[test]
    fn windows_reads_merged_pdf_in_order() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.unwrap();
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let inputs = [picture(dir, "a.png", 80), picture(dir, "b.png", 60)];
        let doc = convert(&inputs, dir, Format::Pdf, false).unwrap();
        let pages = convert(&doc, dir, Format::Png, true).unwrap();
        assert_eq!(pages.len(), 2);
        assert_eq!(image::image_dimensions(&pages[0]).unwrap(), (160, 80));
        assert_eq!(image::image_dimensions(&pages[1]).unwrap(), (120, 80));
        assert_eq!(convert(&doc, dir, Format::Jpg, false).unwrap().len(), 1);
        unsafe { RoUninitialize() };
    }
}
