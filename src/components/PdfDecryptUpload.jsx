import React, { useState, useRef } from "react";

/**
 * Upload component that supports two modes:
 * - Encrypt: POST /api/pdf/encrypt (fields: file, userPassword, ownerPassword?, keyLength?)
 * - Decrypt: POST /api/pdf/decrypt (fields: file, password)
 *
 * The backend returns either:
 * - 200 with Content-Type: application/pdf -> blob download
 * - 400/500 with JSON { success:false, message:"..." } -> show error
 */

export default function PdfDecryptUpload() {
  const [mode, setMode] = useState("decrypt"); // 'decrypt' | 'encrypt'
  const [file, setFile] = useState(null);
  const [userPassword, setUserPassword] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [keyLength, setKeyLength] = useState(128);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const fileRef = useRef(null);

  const MAX_SIZE_BYTES = 50 * 1024 * 1024;
  // use env var if present, otherwise fall back to localhost backend
  const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8080';


  function resetUIStates() {
    setError("");
    setMessage("");
    setUploadProgress(0);
    setDownloadProgress(0);
  }

  function onFileChange(e) {
    resetUIStates();
    const f = e.target.files[0];
    if (!f) {
      setFile(null);
      return;
    }
    if (f.type !== "application/pdf") {
      setError("Please select a PDF file.");
      setFile(null);
      return;
    }
    if (f.size > MAX_SIZE_BYTES) {
      setError(`File too large. Max ${MAX_SIZE_BYTES / (1024 * 1024)} MB.`);
      setFile(null);
      return;
    }
    setFile(f);
  }

  // Generic uploader that handles file response vs JSON error response
  async function uploadEndpoint(path, formData) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", path, true);
      xhr.responseType = "blob";

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          setUploadProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };

      xhr.onprogress = (ev) => {
        // download progress (if server streams)
        if (ev.lengthComputable) {
          setDownloadProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };

      xhr.onload = async () => {
        const ct = xhr.getResponseHeader("Content-Type") || "";
        if (xhr.status === 200 && ct.includes("application/pdf")) {
          // successful PDF response
          resolve({ ok: true, blob: xhr.response });
          return;
        }

        // try to interpret response body as JSON error
        try {
          // xhr.response is Blob; convert to text then parse
          const text = await blobToText(xhr.response || new Blob());
          const parsed = JSON.parse(text);
          reject({ ok: false, message: parsed.message || "Unknown error from server" });
        } catch (e) {
          // fallback plain-text
          try {
            const fallbackText = await blobToText(xhr.response || new Blob());
            reject({ ok: false, message: fallbackText || `Server returned ${xhr.status}` });
          } catch (e2) {
            reject({ ok: false, message: `Server returned ${xhr.status}` });
          }
        }
      };

      xhr.onerror = () => reject({ ok: false, message: "Network error" });
      xhr.send(formData);
    });
  }

  function blobToText(blob) {
    return new Promise((res, rej) => {
      const reader = new FileReader();
      reader.onload = () => res(reader.result);
      reader.onerror = (e) => rej(e);
      reader.readAsText(blob);
    });
  }

  function downloadBlob(blob, suggestedName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    resetUIStates();

    if (!file) {
      setError("Please select a PDF file.");
      return;
    }

    setLoading(true);

    try {
      const form = new FormData();
      form.append("file", file);

      let endpoint = `${API_BASE}/api/pdf/decrypt`;
      if (mode === "decrypt") {
        if (!userPassword) {
          setError("Enter the PDF password to decrypt.");
          setLoading(false);
          return;
        }
        form.append("password", userPassword);
        endpoint = `${API_BASE}/api/pdf/decrypt`;
      } else {
        // encrypt
        if (!userPassword) {
          setError("Enter a user password to encrypt the PDF.");
          setLoading(false);
          return;
        }
        form.append("userPassword", userPassword);
        if (ownerPassword) form.append("ownerPassword", ownerPassword);
        if (keyLength) form.append("keyLength", String(keyLength));
        endpoint = `${API_BASE}/api/pdf/encrypt`;
      }

      const result = await uploadEndpoint(endpoint, form);

      if (result.ok) {
        // Download file
        const suggestedName = (file.name || "document.pdf").replace(/\.pdf$/i, "") + (mode === "decrypt" ? "-decrypted.pdf" : "-encrypted.pdf");
        downloadBlob(result.blob, suggestedName);
        setMessage(mode === "decrypt" ? "Decrypted file downloaded." : "Encrypted file downloaded.");
      }
    } catch (err) {
      // err is { ok:false, message: "..." } from uploadEndpoint
      setError(err.message || "An error occurred");
    } finally {
      setLoading(false);
      setUploadProgress(0);
      setDownloadProgress(0);
      setUserPasswordAfterSubmit();
    }
  }

  function setUserPasswordAfterSubmit() {
    // Security: clear password fields from UI memory after operation
    setUserPassword("");
    setOwnerPassword("");
    if (fileRef.current) fileRef.current.value = "";
    setFile(null);
  }

  return (
    <div className="min-h-screen flex items-center justify-center py-12 px-4">
      <div className="w-full max-w-2xl bg-white/85 backdrop-blur-sm border border-slate-100 rounded-2xl p-6 shadow-lg">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl font-bold text-slate-800">{mode === "decrypt" ? "PDF Decryptor" : "PDF Encryptor"}</h2>
          <div className="flex items-center gap-3">
            <button
              onClick={() => { setMode("decrypt"); resetUIStates(); }}
              className={`px-3 py-1 rounded-md ${mode === "decrypt" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"}`}
            >
              Decrypt
            </button>
            <button
              onClick={() => { setMode("encrypt"); resetUIStates(); }}
              className={`px-3 py-1 rounded-md ${mode === "encrypt" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"}`}
            >
              Encrypt
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-2">PDF file</label>
            <div className="flex gap-3 items-center">
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-indigo-600 text-white cursor-pointer hover:bg-indigo-700">
                Choose file
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/pdf"
                  onChange={onFileChange}
                  className="sr-only"
                />
              </label>

              <div className="flex-1">
                <div className="px-4 py-2 rounded-md border border-dashed border-slate-200 bg-slate-50 text-slate-600 text-sm">
                  {file ? (
                    <div className="flex items-center justify-between">
                      <div className="truncate mr-3">
                        <strong className="text-slate-700">{file.name}</strong>
                        <div className="text-xs text-slate-500">{Math.round(file.size / 1024)} KB</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ""; }}
                        className="text-xs text-red-600 hover:underline ml-2"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div className="text-sm text-slate-400">No file chosen</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-600 mb-2">{mode === "decrypt" ? "Password" : "User password (to open PDF)"}</label>
            <input
              type="password"
              value={userPassword}
              onChange={(e) => setUserPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 p-3 focus:outline-none focus:ring-2 focus:ring-indigo-300"
              placeholder={mode === "decrypt" ? "Enter PDF password" : "Enter user password"}
            />
          </div>

          {mode === "encrypt" && (
            <>
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-2">Owner password (optional)</label>
                <input
                  type="password"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 p-3 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                  placeholder="Owner password (optional)"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-2">Key length</label>
                <select value={keyLength} onChange={(e) => setKeyLength(Number(e.target.value))} className="rounded-md border p-2">
                  <option value={128}>128</option>
                  <option value={256}>256</option>
                  <option value={40}>40</option>
                </select>
              </div>
            </>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? "Processing..." : (mode === "decrypt" ? "Decrypt & Download" : "Encrypt & Download")}
            </button>

            <button
              type="button"
              onClick={() => { setFile(null); setUserPassword(""); setOwnerPassword(""); resetUIStates(); if (fileRef.current) fileRef.current.value = ""; }}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              Reset
            </button>

            <div className="ml-auto text-sm text-slate-500">Max {MAX_SIZE_BYTES / (1024 * 1024)}MB</div>
          </div>

          {(uploadProgress > 0 || downloadProgress > 0) && (
            <div className="space-y-2">
              {uploadProgress > 0 && (
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <div>Upload</div>
                    <div>{uploadProgress}%</div>
                  </div>
                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                    <div style={{ width: `${uploadProgress}%` }} className="h-2 bg-indigo-500 transition-all" />
                  </div>
                </div>
              )}
              {downloadProgress > 0 && (
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <div>Download</div>
                    <div>{downloadProgress}%</div>
                  </div>
                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                    <div style={{ width: `${downloadProgress}%` }} className="h-2 bg-green-500 transition-all" />
                  </div>
                </div>
              )}
            </div>
          )}

          {message && <div className="mt-2 rounded-md bg-green-50 p-3 text-sm text-green-700">{message}</div>}
          {error && <div className="mt-2 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}

          <div className="text-xs text-slate-400 mt-3">
            Note: Files are uploaded to the server. Do not upload documents you are not authorized to modify.
          </div>
        </form>
      </div>
    </div>
  );
}
