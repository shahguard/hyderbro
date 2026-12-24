fn main() {
    #[cfg(not(all(target_os = "windows", target_env = "gnu")))]
    {
        napi_build::setup();
    }
}
