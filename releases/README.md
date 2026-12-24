# Release artifacts

This folder intentionally contains no executable yet. No placeholder or renamed file is used to imitate a Windows build.

On Windows 11 x64, install Node.js LTS, the current stable Rust MSVC toolchain, Microsoft C++ Build Tools with **Desktop development with C++**, and ensure Microsoft Edge WebView2 is available. Then run from the project root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

The script builds the Tauri application, copies the generated NSIS setup to this folder as `StudyFlow-Setup-x64.exe`, and copies the application executable if emitted at the expected target path. Install and manually test the actual installer before distribution.
