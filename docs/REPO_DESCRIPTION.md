# GitHub repository description — Mohamed applies manually

Luna's GitHub App cannot edit repository metadata (description/topics),
so Mohamed copies these exact values in the repo's **About** settings
(gear icon on the repository home page).

## Description (exact)

Offline-first study planner and focus room for Windows — deterministic planning, real soundscapes, your music, and a bundled English↔Arabic translator. No account, no AI chat, data stays on your device.

## Website

https://github.com/Msrfr4/StudyFlow/releases

## Topics (exact, space-separated)

study-planner focus pomodoro productivity windows tauri rust react typescript sqlite offline-first translator arabic

## Why this replaces the old text

The old description said "for Windows and Android — offline, private,
AI-assisted". That is no longer true: Android development is paused,
Windows is the primary platform, and the AI chat was removed in favour of
the bundled offline translator. The app is offline-first with local
SQLite storage and no account.


## Tag hygiene note

Release tags currently mix styles (`1.6.0`, `1.5.0`, `v0.5.0`) and the
`1.5.0` tag points at the same commit as `1.6.0`, so its source archives
contain the 1.6.0 tree. Future releases should use one tag style
(`X.Y.Z`, matching the app version) created from the exact release commit.
Retagging/deleting published tags is an owner action in GitHub Releases.
