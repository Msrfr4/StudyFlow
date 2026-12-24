# Build StudyFlow on GitHub Actions (no local Visual Studio required)

This project includes a Windows CI workflow at `.github/workflows/windows-release.yml`.
It builds the Windows x64 Tauri application on a GitHub-hosted Windows Server 2022 runner.

## What the workflow does

1. Runs on `windows-2022` (the hosted image includes Visual Studio 2022, native C++ build tools, and Windows SDK).
2. Installs Node.js 22 and stable Rust in the cloud runner.
3. Installs npm dependencies.
4. Runs the JavaScript unit tests and SQLite migration smoke test.
5. Builds the Tauri NSIS installer and application executable.
6. Verifies both output files exist.
7. Uploads them as the `StudyFlow-Windows-x64` workflow artifact for 14 days.

## Publish the project to GitHub

1. Download `StudyFlow-GitHub-Ready.zip` and extract its contents into your local `study/StudyFlow/` directory. Allow Windows to replace matching files from the older package. The project root must directly contain `package.json`, `src/`, `src-tauri/`, and `.github/`.
2. Open [github.com/new](https://github.com/new).
3. Choose your own account as owner and name the repository `StudyFlow`.
4. Choose **Private**.
5. Leave **Add a README**, **Add .gitignore**, and **Choose a license** set to their defaults (do not initialize any of them). Create the empty repository.
6. Open PowerShell in the project directory and run:

```powershell
 git --version
 git init
 git branch -M main
 git add .
 git commit -m "Add StudyFlow desktop app and Windows build workflow"
 git remote add origin https://github.com/YOUR-USERNAME/StudyFlow.git
 git push -u origin main
```

Replace `YOUR-USERNAME` with your GitHub username. If Git says that `origin` already exists, run `git remote set-url origin https://github.com/YOUR-USERNAME/StudyFlow.git` instead of `git remote add`.

GitHub may open a browser window for sign-in. The `.github` folder is essential: it contains the workflow. Do not upload `node_modules`, `src-tauri/target`, local databases, API keys, or user data.

The repository root must contain `package.json`, `src/`, `src-tauri/`, and `.github/workflows/windows-release.yml`.

## Start a build

1. Open the repository on GitHub.
2. Select the **Actions** tab.
3. If GitHub asks to enable workflows, enable them.
4. Select **Build StudyFlow for Windows**.
5. Select **Run workflow**, choose the `main` branch, and start it.
6. Open the running workflow and wait for all steps to finish successfully.
7. Under **Artifacts**, download `StudyFlow-Windows-x64`.
8. Extract the downloaded artifact ZIP. It contains the `*-setup.exe` installer and `studyflow.exe` application binary.

The workflow also runs automatically on pushes to `main` or `master`.

## Important notes

- No Visual Studio, MSVC linker, Rust, or Node.js installation is required on your own PC to run the cloud build.
- GitHub Actions downloads build dependencies inside its hosted runner. Your local data usage is limited to uploading the project and downloading the final artifact.
- The artifact is temporary and retained for 14 days. Download it and keep your own copy.
- This workflow produces an unsigned installer unless a code-signing certificate and signing configuration are added later.
- A successful cloud build proves compilation and packaging succeeded. The installer still needs to be installed and manually smoke-tested on a Windows PC.
