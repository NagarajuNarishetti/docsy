const express = require('express');
const pool = require('../config/db');
const multer = require('multer');
const { minioClient } = require('../config/minio');
const { v4: uuidv4 } = require('uuid');
const mammoth = require('mammoth');

const router = express.Router();

// Utility function to clean HTML content to plain text
const cleanHtmlContent = (htmlContent) => {
  if (typeof htmlContent !== 'string') return htmlContent;

  const originalContent = htmlContent;
  const cleanedContent = htmlContent
    .replace(/<[^>]*>/g, '') // Remove all HTML tags
    .replace(/&nbsp;/g, ' ') // Replace &nbsp; with space
    .replace(/&amp;/g, '&') // Replace &amp; with &
    .replace(/&lt;/g, '<') // Replace &lt; with <
    .replace(/&gt;/g, '>') // Replace &gt; with >
    .replace(/&quot;/g, '"') // Replace &quot; with "
    .replace(/&#39;/g, "'") // Replace &#39; with '
    .replace(/\s+/g, ' ') // Replace multiple spaces with single space
    .trim(); // Remove leading/trailing whitespace

  if (originalContent !== cleanedContent) {
    console.log('🧹 Content cleaned:', {
      original: originalContent.substring(0, 100) + '...',
      cleaned: cleanedContent.substring(0, 100) + '...'
    });
  }

  return cleanedContent;
};

// Multer config for memory storage (we'll upload directly to MinIO)
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB limit
  }
});

// Upload media file
router.post("/upload", upload.single("file"), async (req, res) => {
  const { title, type, uploaded_by } = req.body;

  if (!req.file || !title || !type || !uploaded_by) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  try {
    // Generate unique filename
    const fileExtension = req.file.originalname.split('.').pop();
    const uniqueFileName = `${uuidv4()}.${fileExtension}`;
    const bucketName = process.env.AWS_S3_BUCKET;

    // Upload to MinIO
    await minioClient.putObject(
      bucketName,
      uniqueFileName,
      req.file.buffer,
      req.file.size,
      {
        'Content-Type': req.file.mimetype,
        'Original-Name': req.file.originalname
      }
    );

    // Store full MinIO URL for file access
    const file_path = `${process.env.AWS_S3_ENDPOINT}/${bucketName}/${uniqueFileName}`;

    // Extract content for documents
    let content = null;
    if (type === 'document') {
      try {
        // For text-based documents, extract content from the uploaded file
        if (req.file.mimetype.includes('text/') ||
          fileExtension.toLowerCase() === 'txt') {

          // Convert buffer to string for text files
          content = req.file.buffer.toString('utf8');
          console.log('📄 Extracted content from uploaded text document:', content.substring(0, 100) + '...');
        } else if (fileExtension.toLowerCase() === 'docx' || fileExtension.toLowerCase() === 'doc') {
          // For .docx/.doc files, we'll extract content later when needed
          // Store a placeholder or basic content
          content = `Document: ${title}\n\nThis is a ${fileExtension.toUpperCase()} document. Content will be extracted when opened.`;
          console.log('📄 Created placeholder content for uploaded document');
        }
      } catch (contentErr) {
        console.error('⚠️ Warning: Failed to extract content from uploaded document:', contentErr.message);
        // Don't fail the upload if content extraction fails
      }
    }

    // Save to database
    const result = await pool.query(
      `INSERT INTO media (title, type, file_path, uploaded_by, content)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [title, type, file_path, uploaded_by, content]
    );

    res.status(201).json({
      message: "File uploaded successfully to MinIO",
      media: result.rows[0]
    });
  } catch (err) {
    console.error("Error uploading to MinIO:", err.message);
    res.status(500).json({
      error: "Error uploading file",
      detail: err.message
    });
  }
});

// Get media for specific user only ✅
router.get('/', async (req, res) => {
  const userId = req.query.userId;

  if (!userId) {
    return res.status(400).json({
      error: 'Missing userId parameter. Please provide ?userId=your-user-id'
    });
  }

  try {
    // Only get media uploaded by this specific user
    // Replace the media query in GET /media with:
    const result = await pool.query(
      `SELECT m.*, u.username AS uploaded_by_username
   FROM media m
   JOIN users u ON m.uploaded_by = u.id
   WHERE m.uploaded_by = $1
   ORDER BY m.created_at DESC`,
      [userId]
    );
    res.json(result.rows);

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error fetching media' });
  }
});

// Get single media item by ID
router.get('/:id', async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      `SELECT m.*, u.username AS uploaded_by_username
       FROM media m
       JOIN users u ON m.uploaded_by = u.id
       WHERE m.id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Media file not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error fetching media by ID:', err);
    res.status(500).json({ error: 'Error fetching media' });
  }
});

router.get('/upload', (req, res) => {
  res.send("Upload endpoint — use POST with form-data");
});


// Add this to your server/routes/media.js file

// Delete media file
router.delete('/:id', async (req, res) => {
  const { id } = req.params;

  try {
    // Get the file path before deleting the record
    const result = await pool.query('SELECT file_path FROM media WHERE id = $1', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Media file not found' });
    }

    const filePath = result.rows[0].file_path;

    // Delete the database record
    await pool.query('DELETE FROM media WHERE id = $1', [id]);

    // Delete file from MinIO
    try {
      // Extract object name from the full URL
      const urlParts = filePath.split('/');
      const objectName = urlParts[urlParts.length - 1];
      const bucketName = process.env.AWS_S3_BUCKET;

      await minioClient.removeObject(bucketName, objectName);
      console.log(`✅ File deleted from MinIO: ${objectName}`);
    } catch (minioErr) {
      console.error('Error deleting file from MinIO:', minioErr);
      // Don't fail the request if MinIO deletion fails
    }

    res.json({ message: 'Media file deleted successfully' });
  } catch (err) {
    console.error('Error deleting media:', err);
    res.status(500).json({ error: 'Error deleting media file' });
  }
});

// Edit/Update media title
router.patch('/:id', async (req, res) => {
  const { id } = req.params;
  const { title } = req.body;

  console.log('PATCH /media/:id called with:', { id, title });

  if (!title || !title.trim()) {
    console.log('Validation failed: Title is required');
    return res.status(400).json({ error: 'Title is required' });
  }

  try {
    const result = await pool.query(
      'UPDATE media SET title = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [title.trim(), id]
    );

    if (result.rows.length === 0) {
      console.log('No media found with id:', id);
      return res.status(404).json({ error: 'Media file not found' });
    }

    console.log('Media updated successfully:', result.rows[0]);
    res.json({
      message: 'Media updated successfully',
      media: result.rows
    });
  } catch (err) {
    console.error('Error updating media:', err.message);
    console.error('Full error:', err);
    res.status(500).json({ error: 'Error updating media file', detail: err.message });
  }
});

// Save document content
router.patch('/:id/content', async (req, res) => {
  const { id } = req.params;
  const { content, updated_by } = req.body;

  console.log('PATCH /media/:id/content called with:', { id, content: content?.substring(0, 100) + '...' });

  if (!content) {
    return res.status(400).json({ error: 'Content is required' });
  }

  try {
    // First check if the media exists and user has permission
    const mediaResult = await pool.query(
      'SELECT * FROM media WHERE id = $1',
      [id]
    );

    if (mediaResult.rows.length === 0) {
      return res.status(404).json({ error: 'Media file not found' });
    }

    const media = mediaResult.rows[0];

    // Check if user owns the document or has shared access
    if (media.uploaded_by !== updated_by) {
      // Check shared permissions
      const sharedResult = await pool.query(
        'SELECT permission_level FROM media_shared WHERE media_id = $1 AND shared_with = $2',
        [id, updated_by]
      );

      if (sharedResult.rows.length === 0 ||
        !['editor', 'reviewer'].includes(sharedResult.rows[0].permission_level)) {
        return res.status(403).json({ error: 'Permission denied' });
      }
    }

    // Update the document content in database
    const result = await pool.query(
      'UPDATE media SET content = $1, updated_at = CURRENT_TIMESTAMP, updated_by = $2 WHERE id = $3 RETURNING *',
      [content, updated_by, id]
    );

    // Also update the file in MinIO if it's a document
    if (media.type === 'document' && media.file_path) {
      try {
        const { minioClient } = require('../config/minio');
        const bucketName = process.env.AWS_S3_BUCKET;

        // Extract filename from file_path
        let fileName = media.file_path.split('/').pop();

        // Handle different file path formats
        if (media.file_path.includes('localhost:9000')) {
          // MinIO URL format: http://localhost:9000/docsy/filename.txt
          fileName = media.file_path.split('/').pop();
        } else if (media.file_path.includes('docsy/')) {
          // Bucket format: docsy/filename.txt
          fileName = media.file_path.split('docsy/').pop();
        }

        console.log('🔍 Save: File path analysis:', {
          fullPath: media.file_path,
          extractedFileName: fileName,
          bucketName: bucketName
        });

        if (fileName) {
          // Convert HTML content to clean plain text for storage
          const plainTextContent = cleanHtmlContent(content);

          // Update the file in MinIO
          await minioClient.putObject(
            bucketName,
            fileName,
            Buffer.from(plainTextContent, 'utf8'),
            Buffer.byteLength(plainTextContent, 'utf8'),
            {
              'Content-Type': 'text/plain',
              'Original-Name': fileName
            }
          );

          console.log('✅ Document file updated in MinIO successfully');
        }
      } catch (minioErr) {
        console.error('⚠️ Warning: Failed to update MinIO file:', minioErr.message);
        // Don't fail the request if MinIO update fails, just log it
      }
    }

    console.log('Document content updated successfully');
    res.json({
      message: 'Document content saved successfully',
      media: result.rows[0]
    });
  } catch (err) {
    console.error('Error saving document content:', err.message);
    res.status(500).json({ error: 'Error saving document content', detail: err.message });
  }
});

// Get document content from MinIO file
router.get('/:id/content', async (req, res) => {
  const { id } = req.params;

  try {
    // Get media info
    const mediaResult = await pool.query(
      'SELECT * FROM media WHERE id = $1',
      [id]
    );

    if (mediaResult.rows.length === 0) {
      return res.status(404).json({ error: 'Media file not found' });
    }

    const media = mediaResult.rows[0];

    // If it's not a document, return error
    if (media.type !== 'document') {
      return res.status(400).json({ error: 'This endpoint is only for documents' });
    }

    let content = media.content; // Try database content first

    // Always try to load from MinIO file for .docx/.doc files to get the latest content
    // For other files, only load if no content in database
    const shouldLoadFromFile = media.file_path && (
      !content ||
      media.file_path.toLowerCase().includes('.docx') ||
      media.file_path.toLowerCase().includes('.doc')
    );

    if (shouldLoadFromFile) {
      try {
        const { minioClient } = require('../config/minio');
        const bucketName = process.env.AWS_S3_BUCKET;

        // Extract filename from file_path
        let fileName = media.file_path.split('/').pop();

        // Handle different file path formats
        if (media.file_path.includes('localhost:9000')) {
          // MinIO URL format: http://localhost:9000/docsy/filename.txt
          fileName = media.file_path.split('/').pop();
        } else if (media.file_path.includes('docsy/')) {
          // Bucket format: docsy/filename.txt
          fileName = media.file_path.split('docsy/').pop();
        }

        console.log('🔍 Content: File path analysis:', {
          fullPath: media.file_path,
          extractedFileName: fileName,
          bucketName: bucketName
        });

        if (fileName) {
          console.log('🔍 Content: Attempting to load content from MinIO file:', fileName);
          // Get the file from MinIO
          const fileStream = await minioClient.getObject(bucketName, fileName);

          // Convert stream to string
          const chunks = [];
          fileStream.on('data', (chunk) => chunks.push(chunk));

          await new Promise((resolve, reject) => {
            fileStream.on('end', () => {
              const fileBuffer = Buffer.concat(chunks);

              // Handle different file types
              const fileExtension = fileName.split('.').pop().toLowerCase();

              if (fileExtension === 'docx' || fileExtension === 'doc') {
                // Handle .docx/.doc files using mammoth
                mammoth.extractRawText({ buffer: fileBuffer })
                  .then(result => {
                    content = result.value;
                    console.log('✅ Content extracted from .docx file using mammoth');
                    resolve();
                  })
                  .catch(mammothErr => {
                    console.error('⚠️ Mammoth extraction failed:', mammothErr.message);
                    content = 'Error extracting content from document file.';
                    resolve();
                  });
              } else {
                // Handle text files
                const fileContent = fileBuffer.toString('utf8');
                content = fileContent;
                console.log('✅ Content loaded from text file');
                resolve();
              }
            });
            fileStream.on('error', reject);
          });

          console.log('✅ Content loaded from MinIO file');

          // Update database with the loaded content
          await pool.query(
            'UPDATE media SET content = $1 WHERE id = $2',
            [content, id]
          );
        }
      } catch (minioErr) {
        console.error('⚠️ Warning: Failed to load from MinIO file:', minioErr.message);
        // If MinIO fails, return empty content
        content = '';
      }
    }

    // Clean HTML content if present
    let cleanContent = cleanHtmlContent(content || '');

    res.json({
      content: cleanContent,
      media_id: id,
      title: media.title,
      type: media.type
    });
  } catch (err) {
    console.error('Error getting document content:', err.message);
    res.status(500).json({ error: 'Error getting document content', detail: err.message });
  }
});

// Download document with updated content
router.get('/:id/download', async (req, res) => {
  const { id } = req.params;

  try {
    // Get media info
    const mediaResult = await pool.query(
      'SELECT * FROM media WHERE id = $1',
      [id]
    );

    if (mediaResult.rows.length === 0) {
      return res.status(404).json({ error: 'Media file not found' });
    }

    const media = mediaResult.rows[0];

    // If it's not a document, return error
    if (media.type !== 'document') {
      return res.status(400).json({ error: 'This endpoint is only for documents' });
    }

    let content = media.content; // Try database content first

    // Always try to load from MinIO file for uploaded documents
    // This ensures we get the most up-to-date content from the actual file
    if (media.file_path) {
      try {
        const { minioClient } = require('../config/minio');
        const bucketName = process.env.AWS_S3_BUCKET;

        // Extract filename from file_path
        let fileName = media.file_path.split('/').pop();

        // Handle different file path formats
        if (media.file_path.includes('localhost:9000')) {
          // MinIO URL format: http://localhost:9000/docsy/filename.txt
          fileName = media.file_path.split('/').pop();
        } else if (media.file_path.includes('docsy/')) {
          // Bucket format: docsy/filename.txt
          fileName = media.file_path.split('docsy/').pop();
        }

        console.log('🔍 Download: File path analysis:', {
          fullPath: media.file_path,
          extractedFileName: fileName,
          bucketName: bucketName
        });

        if (fileName) {
          console.log('🔍 Download: Attempting to load content from MinIO file:', fileName);

          // Get the file from MinIO
          const fileStream = await minioClient.getObject(bucketName, fileName);

          // Convert stream to string
          const chunks = [];
          fileStream.on('data', (chunk) => chunks.push(chunk));

          await new Promise((resolve, reject) => {
            fileStream.on('end', () => {
              const fileBuffer = Buffer.concat(chunks);

              // Handle different file types
              const fileExtension = fileName.split('.').pop().toLowerCase();

              if (fileExtension === 'docx' || fileExtension === 'doc') {
                // Handle .docx/.doc files using mammoth
                mammoth.extractRawText({ buffer: fileBuffer })
                  .then(result => {
                    const extractedContent = result.value;
                    console.log('📄 Download: Raw content from .docx file:', extractedContent.substring(0, 100) + '...');

                    // Use extracted content if it's not empty, otherwise fall back to database content
                    if (extractedContent && extractedContent.trim()) {
                      content = extractedContent;
                      console.log('✅ Download: Content extracted from .docx file, length:', extractedContent.length);
                    } else {
                      console.log('⚠️ Download: .docx file is empty, using database content');
                    }
                    resolve();
                  })
                  .catch(mammothErr => {
                    console.error('⚠️ Download: Mammoth extraction failed:', mammothErr.message);
                    console.log('📄 Download: Falling back to database content');
                    resolve();
                  });
              } else {
                // Handle text files
                const fileContent = fileBuffer.toString('utf8');
                console.log('📄 Download: Raw content from text file:', fileContent.substring(0, 100) + '...');

                // Use MinIO content if it's not empty, otherwise fall back to database content
                if (fileContent && fileContent.trim()) {
                  content = fileContent;
                  console.log('✅ Download: Content loaded from text file, length:', fileContent.length);
                } else {
                  console.log('⚠️ Download: Text file is empty, using database content');
                }
                resolve();
              }
            });
            fileStream.on('error', reject);
          });
        }
      } catch (minioErr) {
        console.error('⚠️ Download: Warning: Failed to load from MinIO file:', minioErr.message);
        console.log('📄 Download: Falling back to database content');
        // If MinIO fails, keep the database content
      }
    }

    // Set response headers for download
    res.setHeader('Content-Type', 'text/plain');
    res.setHeader('Content-Disposition', `attachment; filename="${media.title}.txt"`);

    // Clean HTML content if present
    let cleanContent = cleanHtmlContent(content || 'No content available');

    // Send the clean content
    res.send(cleanContent);
  } catch (err) {
    console.error('Error downloading document:', err.message);
    res.status(500).json({ error: 'Error downloading document', detail: err.message });
  }
});


module.exports = router;