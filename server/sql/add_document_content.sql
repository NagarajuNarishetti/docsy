-- Add document content support to media table
DO $$
BEGIN
  -- Add content column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name='media' AND column_name='content'
  ) THEN
    ALTER TABLE media ADD COLUMN content TEXT;
  END IF;

  -- Add updated_by column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name='media' AND column_name='updated_by'
  ) THEN
    ALTER TABLE media ADD COLUMN updated_by UUID REFERENCES users(id);
  END IF;

  -- Add updated_at column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name='media' AND column_name='updated_at'
  ) THEN
    ALTER TABLE media ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
  END IF;
END
$$;

-- Create index for content search
CREATE INDEX IF NOT EXISTS idx_media_content ON media USING gin(to_tsvector('english', content));

-- Create index for updated_by
CREATE INDEX IF NOT EXISTS idx_media_updated_by ON media(updated_by);
