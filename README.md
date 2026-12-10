# Classroom Export

Saves a Google Classroom class as **one zip** in `Downloads/Classroom Export/<class>.zip`. It's a single download with no save dialog for each file. Inside:

- `README.md`: what's in the zip
- `classwork.md`: every classwork item by topic, with instructions, due dates and attachment links
- `posts.md`: every Stream announcement (syllabus, exam notes, reminders)
- `Classwork/<topic>/<item>/…` and `Posts/<date> - <post>/…`: the attached files. Google Docs and Slides are saved as PDF, Sheets as .xlsx, and Drive files as they are. YouTube, Forms and web links are listed in the .md files.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick this `classroom-export` folder (the green download-arrow icon).

## Use

1. Open a class in Classroom, click the green icon, then click **Export this class**.
2. The tab switches to Classwork, then to Stream, while it reads them. A green banner at the bottom shows progress.
3. A **Classroom Export** tab then opens, downloads the attachments with your Google login, and saves the zip.
4. Click **Show in folder** to open it.

Files that Google won't give you (deleted, no access, or over 300 MB) are marked ⚠️ on that page and listed with their links in the .md files.
