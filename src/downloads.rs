//! Recent files in the Windows Downloads known folder. No browser history or background scan.
use super::*;
use std::{cmp::Reverse, collections::BinaryHeap, os::windows::fs::MetadataExt};
use windows::Win32::Storage::FileSystem::{FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_REPARSE_POINT, FILE_ATTRIBUTE_SYSTEM};

const LIMIT: usize = 100;

#[derive(Serialize, Eq, PartialEq, Ord, PartialOrd)]
pub struct Download {
    created: u64,
    name: String,
    size: u64,
}

fn complete_file(name: &str, meta: &fs::Metadata) -> bool {
    let skip = FILE_ATTRIBUTE_HIDDEN.0 | FILE_ATTRIBUTE_SYSTEM.0 | FILE_ATTRIBUTE_REPARSE_POINT.0;
    meta.is_file() && meta.file_attributes() & skip == 0
        && !name.starts_with('.') && !name.contains(':')
        && !Path::new(name).extension().and_then(|e| e.to_str()).is_some_and(|e| {
            matches!(e.to_ascii_lowercase().as_str(), "crdownload" | "part" | "partial" | "tmp" | "download")
        })
}

fn recent(dir: &Path, limit: usize) -> Res<Vec<Download>> {
    let entries = match fs::read_dir(dir) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
        r => r.map_err(err)?,
    };
    let mut newest = BinaryHeap::with_capacity(limit + 1);
    for entry in entries.flatten() {
        let (Ok(meta), Ok(name)) = (entry.metadata(), entry.file_name().into_string()) else { continue };
        if !complete_file(&name, &meta) {
            continue;
        }
        // Downloads can carry their original modification time from the server.
        let Ok(date) = meta.created().or_else(|_| meta.modified()) else { continue };
        let created = date.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
        newest.push(Reverse(Download { created, name, size: meta.len() }));
        if newest.len() > limit {
            newest.pop();
        }
    }
    Ok(newest.into_sorted_vec().into_iter().map(|Reverse(item)| item).collect())
}

#[tauri::command]
pub async fn list_downloads(app: AppHandle) -> Res<Vec<Download>> {
    let dir = app.path().download_dir().map_err(err)?;
    tauri::async_runtime::spawn_blocking(move || recent(&dir, LIMIT)).await.map_err(err)?
}

#[tauri::command]
pub async fn download_action(app: AppHandle, action: String, name: Option<String>) -> Res<()> {
    let dir = app.path().download_dir().map_err(err)?;
    if action == "folder" {
        return open_path(&app, &dir);
    }
    let name = name.ok_or("Choose a download")?;
    let path = dir.join(bare_name(&name)?);
    if !fs::symlink_metadata(&path).is_ok_and(|m| complete_file(&name, &m)) {
        return Err("File unavailable. Refresh Downloads.".into());
    }
    match action.as_str() {
        "reveal" => app.opener().reveal_item_in_dir(path).map_err(err),
        "shelf" => shelf::shelf_add(app, vec![path]).await.map(|_| ()),
        "copy" => shelf::copy_files(&[path]),
        "drag" => shots::drag_out(&app, vec![path], None).map(|_| ()),
        _ => Err("Unknown download action".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recent_skips_unfinished_and_nested_files_and_caps_results() {
        let dir = std::env::temp_dir().join(format!("crashpad-downloads-{}", std::process::id()));
        fs::create_dir_all(dir.join("folder")).unwrap();
        for f in ["folder/nested", "café.pdf", "test.zip", "a.PART", "b.crdownload", ".hidden", "new.tmp"] {
            fs::write(dir.join(f), b"abc").unwrap();
        }
        let all = recent(&dir, LIMIT).unwrap();
        assert_eq!(all.len(), 2);
        assert!(all.iter().all(|f| f.size == 3 && (f.name == "café.pdf" || f.name == "test.zip")));
        assert!(all[0].created >= all[1].created);
        assert!(recent(&dir, 1).unwrap() == all[..1]);
        fs::remove_dir_all(dir).unwrap();
    }
}
