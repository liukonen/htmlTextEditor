
# Html Text Editor

Tags: `PWA` `JavaScript` `Text Manipulation` `Bootstrap` `Browser Utility`
A consolidated, browser-based toolkit providing a unified interface for common text transformations, code formatting, and data manipulation.

## Context & Story

This utility consolidates various standalone micro-applications—previously siloed into separate scripts—into a single, cohesive Progressive Web Application (PWA). The goal was to move these powerful developer tools off of constrained desktop environments and make them universally accessible via the web, supporting file input via drag-and-drop or explicit file selection.

## Architecture & Decisions

*   **PWA Implementation:** Utilizes a Web Manifest (`manifest.json`) to enable installation on local operating systems, providing a native-app feel within the browser ecosystem.
*   **Framework Agnostic:** Built primarily with vanilla JavaScript and standard HTML/CSS, minimizing external framework dependencies to ensure maximum portability and low overhead.
*   **UI/UX:** Leverages Bootstrap 5 for responsive, component-based structure, ensuring a professional, consistent UI across devices.
*   **File Handling:** Implemented robust file I/O support via the File API, accepting input through both file selection (`<input type="file">`) and native drag-and-drop events.
*   **Utility Grouping:** Core functionality (e.g., case conversion, encoding, formatting) is grouped via context-aware buttons and dropdown menus to prevent interface clutter while maintaining discoverability.

## Key Features

*   **Comprehensive Utility Suite:** Includes dedicated functions for string trimming (start, end, all), URL encoding/decoding, and Base64 encoding/decoding.
*   **Code Formatting:** Integrated support for beautifying structured data types, including XML, JSON, CSS, and SQL, using external libraries.
*   **Data Transformation:** Offers advanced data manipulation tools such as list deduplication, sorting, and pattern-matching merges between multiple text inputs.
*   **Persistence & Export:** Supports multiple native export formats (TXT, JSON, XML, CSV, CSS, SQL) and includes local caching mechanisms for quick data saving within the browser session.
*   **Accessibility:** Includes text-to-speech functionality (`speak()`) for immediate content review.

## Quick Start

1. Install dependencies with the checked-in pnpm lockfile:
   ```bash
   pnpm install --frozen-lockfile
   ```
2. Build the JavaScript and SCSS outputs:
   ```bash
   pnpm run build
   ```
3. Serve the `docs/` directory locally (the app uses a manifest and service worker, so use a web server rather than opening the HTML file directly):
   ```bash
   npx http-server ./docs
   ```
4. Open the local URL printed by the server.

## ✨ Features Overview

*   **Universal Text Editor:** Primary workspace for raw text input.
*   **Data Formatting Tools:** Specialized handlers for formatting data structures (e.g., CSV, JSON preparation).
*   **Encoding:** Built-in tools for Base64 and URL encoding/decoding.
*   **Utility Modules:** Includes dedicated functions for:
    *   Trimming Whitespace
    *   Case Conversion (CamelCase, Snake_Case, PascalCase)
    *   URL Encoding/Decoding
*   **Interactive UI:** Built with modern JavaScript/HTML, offering instant feedback and minimal boilerplate.

## 🚀 Getting Started

### Prerequisites
*   Node.js and pnpm installed on your local machine.

### Installation
1.  **Clone the Repository:**
    ```bash
    git clone <repository-url>
    cd <repository-directory>
    ```
2.  **Install Dependencies:**
    ```bash
    pnpm install --frozen-lockfile
    ```

### Running the Application
Due to the nature of modern web applications, a local server is required to serve the files correctly.

```bash
pnpm run build
npx http-server ./docs
```


The application will be accessible at the local URL printed by the server.

### Build and stylesheet workflow

- Edit maintained styles in `docs/css/editor.scss`.
- Run `pnpm run build-css` to compile SCSS once, or `pnpm run watch-css` to recompile as you edit.
- Run `pnpm run build-editor-app` to compile the redesigned page's JavaScript by itself.
- Run `pnpm run build` before publishing. It builds the redesigned app script, original-page scripts, service worker, and `docs/css/editor.css`.
- Run `pnpm test` for JavaScript syntax checks.
- Large-file prompts currently use conservative code thresholds (10 MiB for opening a file, 5 MiB for memory-heavy actions, and 2 MiB for detailed metrics/search counts). These are protective prompts and UI limits, not a tested maximum file-size guarantee.

### Large documents

The editor uses a native `<textarea>`, which keeps the complete document available to the browser and does not virtualize its text. The app now avoids repeated per-keystroke draft snapshots, delays autosave longer for large drafts, skips expensive counts/search counts above the configured size, and prompts before memory-heavy actions. These changes reduce avoidable overhead but do not make arbitrarily large documents safe. Editing very large files smoothly would require a chunked/virtualized editor model and separate validation of selection, undo, search, and file saving.

### Saving and cache

- Use the single **Save As** action to choose a filename and format. Supported browsers open their native file picker; browsers without that API use the built-in filename/type dialog and download fallback.
- Use **Cache → Save Current** to add a cache entry. Each cached entry has a load control and a per-entry **Remove** button. Entries from the older IndexedDB and compressed localStorage cache formats remain readable.
- Word wrap is available from the toolbar and Edit menu. On large documents, enabling it warns that browser layout may take longer.

### ⚙️ Usage Guide

The application is divided into modular sections. Use the input text field to paste content, and the corresponding control buttons to apply transformations.

#### 📋 1. Text Transformations

Select a transformation type and click the corresponding button. The output will appear in the designated output panel.

* Open and edit text files.
* Perform various text operations such as single line, distinct list, sort list, upper case, lower case, duplicate lines, trim, base64 encoding/decoding, XML namespace removal, and beautify.
* Get distinct and matching items from two lists.
* Speak the text.
* Clear the text.
* Copy the text to the clipboard.
* Save the text as different file formats.
* Save and clear items from the cache.

#### 🧱 Technology Stack

* HTML5: Structure of the user interface.
* CSS3: Styling and responsiveness (Utilizing Flexbox/Grid).
* JavaScript (ES6+): Core application logic and interactivity.

#### 🤝 Contributing
We welcome contributions! If you find a bug, or have an idea for a new utility function, please follow these steps:

1. Fork the repository.
2. Create a new feature branch (git checkout -b feature/AmazingFeature).
3. Commit your changes (git commit -m 'feat: Add amazing feature').
4. Push to the branch (git push origin feature/AmazingFeature).
5. Open a Pull Request!

#### 📄 License

This project is licensed under the MIT License - see the [MIT License](LICENSE) file for details.
