# Document Content Loading Fix

## Problem Description
When opening documents in the Docsy application, documents were loading as empty even though they contained text content. The issue was related to a naming mismatch between how files were stored in MinIO (with UUID names) and how they were displayed in the web interface (with user-friendly names).

## Root Cause Analysis
1. **File Storage**: Files were stored in MinIO with UUID names (e.g., `17165340-a96b-4f1f-b9b4-e9dbe735796b.docx`)
2. **Database Storage**: The `file_path` in the database was stored as full MinIO URLs (e.g., `http://localhost:9000/docsy/17165340-a96b-4f1f-b9b4-e9dbe735796b.docx`)
3. **Content Extraction Issues**: 
   - Filename extraction logic was inconsistent across different endpoints
   - .docx files were being treated as text files instead of binary files
   - Content loading logic only worked for files without existing database content

## Fixes Implemented

### 1. Fixed Filename Extraction Logic
**File**: `server/routes/media.js`
- Updated filename extraction to handle different file path formats consistently
- Added proper handling for MinIO URL format and bucket format
- Applied fixes to content loading, content saving, and download endpoints

### 2. Added .docx File Support
**File**: `server/routes/media.js`
- Installed `mammoth` library for .docx file content extraction
- Updated content loading logic to handle .docx files as binary files
- Added proper content extraction for both content and download endpoints

### 3. Improved Content Loading Strategy
**File**: `server/routes/media.js`
- Modified content endpoint to always load from MinIO for .docx/.doc files
- For other file types, only load from MinIO if no database content exists
- Added better error handling and logging

### 4. Enhanced Upload Process
**File**: `server/routes/media.js`
- Updated upload endpoint to handle different file types appropriately
- For .txt files: extract content directly
- For .docx/.doc files: create placeholder content (actual extraction happens when opened)

## Testing Results
- ✅ Document details endpoint works correctly
- ✅ Content endpoint now extracts .docx content properly (634 characters vs 35 characters)
- ✅ Download endpoint returns clean text content instead of binary data
- ✅ Frontend can now load document content successfully

## Files Modified
1. `server/routes/media.js` - Main fixes for content loading and file handling
2. `server/package.json` - Added mammoth dependency

## Dependencies Added
- `mammoth` - For .docx file content extraction

## Impact
- Documents now load with their actual content instead of appearing empty
- .docx files are properly handled and their text content is extracted
- Improved reliability of content loading across different file types
- Better error handling and logging for debugging
