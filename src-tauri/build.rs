fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "refs_root",
            "list_dir",
            "read_text",
            "write_text",
            "write_bytes",
            "rename_path",
            "rename_board",
            "trash_board",
            "read_range",
            "app_state_read",
            "app_state_write",
            "read_pasteboard",
            "import_file",
            "import_bytes",
            "make_preview",
            "psd_size",
            "save_pasteboard_image",
            "inbox_list",
            "inbox_take",
            "mcp_info",
            "write_pasteboard_text",
        ])),
    )
    .expect("failed to run tauri-build");
}
