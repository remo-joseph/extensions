// PDF upload utilities for Google Slides → Wayground passage export

import { debugLog, errorLog } from '../../shared/debug.js';

// Maximum PDF file size allowed by Wayground (50 MB)
const MAX_PDF_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_PDF_SIZE_MB = 50;

/**
 * Complete PDF upload flow running entirely in a tab context:
 * 1. Download PDF from Google Drive API
 * 2. Get signed URL from Quizizz media server
 * 3. Upload PDF to signed URL
 * 
 * All operations run in tab context to avoid CORS issues from service worker.
 * 
 * @param {string} accessToken - Google access token
 * @param {string} fileId - Google file ID
 * @param {number} tabId - Wayground tab ID
 * @returns {Promise<{success: boolean, pdfUrl?: string, error?: string}>}
 */
export async function uploadGoogleFilePdf(accessToken, fileId, tabId) {
  debugLog('[PDF] Starting PDF upload flow in tab context for fileId:', fileId);
  
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (token, fId) => {
      try {
        // Step 1: Download PDF from Google Drive
        console.log('[WG Extension] [PDF] Downloading PDF from Google...');
        
        const downloadResponse = await fetch(
          `https://www.googleapis.com/drive/v3/files/${fId}/export?mimeType=application/pdf`,
          {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${token}`
            }
          }
        );
        
        if (!downloadResponse.ok) {
          const errorText = await downloadResponse.text();
          console.error('[WG Extension] [PDF] Google export failed:', downloadResponse.status, errorText);
          return { 
            success: false, 
            error: `Failed to download PDF from Google: ${downloadResponse.status}` 
          };
        }
        
        const pdfBlob = await downloadResponse.blob();
        const pdfSizeMB = (pdfBlob.size / (1024 * 1024)).toFixed(2);
        console.log('[WG Extension] [PDF] Downloaded PDF, size:', pdfBlob.size, 'bytes (', pdfSizeMB, 'MB)');
        
        if (pdfBlob.size === 0) {
          return { success: false, error: 'Downloaded PDF is empty' };
        }
        
        // Check if PDF exceeds the 50 MB limit
        const maxSizeBytes = 50 * 1024 * 1024; // 50 MB
        if (pdfBlob.size > maxSizeBytes) {
          console.warn('[WG Extension] [PDF] File too large:', pdfSizeMB, 'MB (max 50 MB)');
          return { 
            success: false, 
            error: `PDF_TOO_LARGE`,
            errorDetail: `The PDF is ${pdfSizeMB} MB, which exceeds the 50 MB limit. Using link embed instead.`,
            sizeMB: parseFloat(pdfSizeMB)
          };
        }
        
        // Step 2: Get signed upload URL from Quizizz media server
        console.log('[WG Extension] [PDF] Getting signed upload URL...');
        
        const requestId = Math.random().toString(36).substring(7);
        const urlResponse = await fetch(
          `https://media.quizizz.com/_mdserver/main/getUploadURL?destination=quizzes&metadata=${encodeURIComponent(JSON.stringify({ 'Content-Type': 'application/pdf' }))}&_=${requestId}&enableAcceleration=true`,
          {
            method: 'POST',
            headers: {
              'Accept': 'application/json, text/plain, */*'
            }
          }
        );
        
        if (!urlResponse.ok) {
          const errorText = await urlResponse.text();
          console.error('[WG Extension] [PDF] Media server error:', urlResponse.status, errorText);
          return { success: false, error: `Media server error: ${urlResponse.status}` };
        }
        
        const urlData = await urlResponse.json();
        console.log('[WG Extension] [PDF] Signed URL response:', JSON.stringify(urlData));
        
        // Response format: { success: true, data: { signedUrl: "...", finalUrl: "..." } }
        if (!urlData.success || !urlData.data) {
          return { success: false, error: 'Invalid response from media server' };
        }
        
        const { signedUrl, finalUrl } = urlData.data;
        
        if (!signedUrl || !finalUrl) {
          return { success: false, error: 'Missing URLs in media server response' };
        }
        
        // Step 3: Upload PDF to signed URL
        console.log('[WG Extension] [PDF] Uploading PDF to S3...');
        
        const uploadResponse = await fetch(signedUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/pdf'
          },
          body: pdfBlob
        });
        
        if (!uploadResponse.ok) {
          console.error('[WG Extension] [PDF] S3 upload failed:', uploadResponse.status);
          return { success: false, error: `S3 upload failed: ${uploadResponse.status}` };
        }
        
        console.log('[WG Extension] [PDF] Upload complete! Final URL:', finalUrl);
        return { success: true, pdfUrl: finalUrl };
        
      } catch (error) {
        console.error('[WG Extension] [PDF] Error in upload flow:', error);
        return { success: false, error: error.message };
      }
    },
    args: [accessToken, fileId]
  });
  
  const uploadResult = result[0]?.result;
  
  if (!uploadResult) {
    errorLog('[PDF] Script execution returned no result');
    return { success: false, error: 'Script execution failed' };
  }
  
  if (!uploadResult.success) {
    errorLog('[PDF] Upload flow failed:', uploadResult.error);
    return { success: false, error: uploadResult.error };
  }
  
  debugLog('[PDF] Upload flow complete, PDF URL:', uploadResult.pdfUrl);
  return { success: true, pdfUrl: uploadResult.pdfUrl };
}

/**
 * Upload a PDF from a direct URL to Wayground media server:
 * 1. Download PDF in service worker context (host_permissions grant cross-origin access)
 * 2. Pass PDF data to Wayground tab for signed URL + S3 upload (avoids CORS from tab)
 *
 * @param {string} pdfUrl - Direct URL to the PDF file
 * @param {number} tabId - Wayground tab ID
 * @returns {Promise<{success: boolean, pdfUrl?: string, error?: string}>}
 */
export async function uploadPdfFromUrl(pdfUrl, tabId) {
  debugLog('[PDF] Starting PDF upload from URL:', pdfUrl);

  // Step 1: Download PDF in service worker context (host_permissions allow cross-origin fetch)
  let pdfArrayBuffer;
  try {
    const response = await fetch(pdfUrl);
    if (!response.ok) {
      errorLog('[PDF] Download failed:', response.status);
      return { success: false, error: `Failed to download PDF: ${response.status}` };
    }
    pdfArrayBuffer = await response.arrayBuffer();
  } catch (err) {
    errorLog('[PDF] Download error:', err.message);
    return { success: false, error: `Failed to download PDF: ${err.message}` };
  }

  const pdfSizeBytes = pdfArrayBuffer.byteLength;
  const pdfSizeMB = (pdfSizeBytes / (1024 * 1024)).toFixed(2);
  debugLog('[PDF] Downloaded PDF, size:', pdfSizeBytes, 'bytes (', pdfSizeMB, 'MB)');

  if (pdfSizeBytes === 0) {
    return { success: false, error: 'Downloaded PDF is empty' };
  }

  if (pdfSizeBytes > MAX_PDF_SIZE_BYTES) {
    return {
      success: false,
      error: 'PDF_TOO_LARGE',
      errorDetail: `The PDF is ${pdfSizeMB} MB, which exceeds the ${MAX_PDF_SIZE_MB} MB limit.`
    };
  }

  // Convert ArrayBuffer to base64 string for transfer (ArrayBuffer is not serializable via executeScript args)
  const bytes = new Uint8Array(pdfArrayBuffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  const pdfBase64 = btoa(binary);

  // Step 2: Pass PDF data to Wayground tab for media server upload + S3
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (base64Data) => {
      try {
        // Decode base64 back to Blob
        const binaryStr = atob(base64Data);
        const byteArray = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          byteArray[i] = binaryStr.charCodeAt(i);
        }
        const pdfBlob = new Blob([byteArray], { type: 'application/pdf' });

        // Get signed upload URL from Quizizz media server
        console.log('[WG Extension] [PDF] Getting signed upload URL...');

        const requestId = Math.random().toString(36).substring(7);
        const urlResponse = await fetch(
          `https://media.quizizz.com/_mdserver/main/getUploadURL?destination=quizzes&metadata=${encodeURIComponent(JSON.stringify({ 'Content-Type': 'application/pdf' }))}&_=${requestId}&enableAcceleration=true`,
          {
            method: 'POST',
            headers: {
              'Accept': 'application/json, text/plain, */*'
            }
          }
        );

        if (!urlResponse.ok) {
          const errorText = await urlResponse.text();
          console.error('[WG Extension] [PDF] Media server error:', urlResponse.status, errorText);
          return { success: false, error: `Media server error: ${urlResponse.status}` };
        }

        const urlData = await urlResponse.json();

        if (!urlData.success || !urlData.data) {
          return { success: false, error: 'Invalid response from media server' };
        }

        const { signedUrl, finalUrl } = urlData.data;

        if (!signedUrl || !finalUrl) {
          return { success: false, error: 'Missing URLs in media server response' };
        }

        // Upload PDF to signed URL
        console.log('[WG Extension] [PDF] Uploading PDF to S3...');

        const uploadResponse = await fetch(signedUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/pdf'
          },
          body: pdfBlob
        });

        if (!uploadResponse.ok) {
          console.error('[WG Extension] [PDF] S3 upload failed:', uploadResponse.status);
          return { success: false, error: `S3 upload failed: ${uploadResponse.status}` };
        }

        console.log('[WG Extension] [PDF] Upload complete! Final URL:', finalUrl);
        return { success: true, pdfUrl: finalUrl };

      } catch (error) {
        console.error('[WG Extension] [PDF] Error in upload flow:', error);
        return { success: false, error: error.message };
      }
    },
    args: [pdfBase64]
  });

  const uploadResult = result[0]?.result;

  if (!uploadResult) {
    errorLog('[PDF] Script execution returned no result');
    return { success: false, error: 'Script execution failed' };
  }

  if (!uploadResult.success) {
    errorLog('[PDF] URL upload flow failed:', uploadResult.error);
    return { success: false, error: uploadResult.error };
  }

  debugLog('[PDF] URL upload flow complete, PDF URL:', uploadResult.pdfUrl);
  return { success: true, pdfUrl: uploadResult.pdfUrl };
}
