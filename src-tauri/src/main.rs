#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "windows")]
mod startup_guard {
    use std::ffi::c_void;

    const ERROR_ALREADY_EXISTS: u32 = 183;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(
            lp_mutex_attributes: *const c_void,
            b_initial_owner: i32,
            lp_name: *const u16,
        ) -> isize;
        fn GetLastError() -> u32;
    }

    /// Acquires an app-lifetime Windows mutex before touching WebView2 files so a
    /// secondary launch cannot delete caches or lockfiles of a running instance.
    pub fn is_primary_instance() -> bool {
        let name: Vec<u16> = "Local\\com.pelops.ivorypersonal.startup-guard\0"
            .encode_utf16()
            .collect();
        unsafe {
            let handle = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
            if handle == 0 {
                return false;
            }
            GetLastError() != ERROR_ALREADY_EXISTS
        }
    }

    pub fn cleanup_stale_webview_lock() {
        if !is_primary_instance() {
            return;
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let lock_path = std::path::PathBuf::from(local_app_data)
                .join("com.pelops.ivorypersonal")
                .join("EBWebView")
                .join("lockfile");
            if lock_path.exists() {
                let _ = std::fs::remove_file(lock_path);
            }
        }
    }
}

fn main() {
    #[cfg(target_os = "windows")]
    startup_guard::cleanup_stale_webview_lock();

    ivory_personal_lib::run()
}
