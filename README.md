# My Classes

An app for running private classes. It shows Obsidian lesson notes, books, class dates, fees and Google Calendar in one place.

- **Laptop:** works on a normal folder of notes. No internet needed.
- **Phone:** the same app, reading the notes from a private GitHub repository. Works offline and sends changes later.

No notes, students or fees are kept in this repository.

## Laptop app

`npm install`, then `npm run build` makes the Windows installer in `dist/`. It needs git (GitHub Desktop is enough) for the backup.
The first time, the app looks for a folder called `My Classes` in `OL-classes-notes` on the desktop. If it is not there, it asks for the folder.
`npm run web` runs it in a browser instead, at http://localhost:4321.

## How lessons are stored

Lessons are the Markdown files in `<class>/3-notes`. Each `##` heading is one part of a lesson.
A part that has been taught has the line `- [x] Taught` under its heading.
The place where a class stopped is the line `> [!bookmark] Stopped here`.
Students, class dates and payments are in `My Classes/_app/data.json`.

## Files

| File | What it does |
|---|---|
| `desktop.js` | The Windows app: window, start with Windows |
| `server.js` | Laptop server |
| `git.js` | Backup to GitHub and bringing in phone changes |
| `docs/` | The app itself, for laptop and phone |
| `docs/calendar-script.txt` | Google Apps Script that connects the calendar |
| `test/` | Tests: `npm test` |
