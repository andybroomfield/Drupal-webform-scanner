import React, { useRef, useState } from 'react';
import { Camera, Upload, Image as ImageIcon, Loader2, Check, Copy, X, Settings2, FileCode2, FileText, File as FileIcon } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { processFormImage, processFormText, ProcessingResult } from '../services/geminiService';
import mammoth from 'mammoth';

type ExportMode = 'elements' | 'config';

export default function FormProcessor() {
  const [image, setImage] = useState<string | null>(null);
  const [extractedText, setExtractedText] = useState<string | null>(null);
  const [fileMimeType, setFileMimeType] = useState<string>("image/jpeg");
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingError, setProcessingError] = useState<string | null>(null);
  const [loadingMessageIndex, setLoadingMessageIndex] = useState(0);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [exportMode, setExportMode] = useState<ExportMode>('elements');
  const [extractionMode, setExtractionMode] = useState<'standard' | 'flowchart'>('standard');
  const [useProcessedText, setUseProcessedText] = useState(false);
  const [textFormat, setTextFormat] = useState("basic_html");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const startCamera = async () => {
    setIsCameraActive(true);
    setResult(null);
    setProcessingError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment' } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Error accessing camera:", err);
      alert("Could not access camera. Please check permissions.");
      setIsCameraActive(false);
    }
  };

  const stopCamera = () => {
    const stream = videoRef.current?.srcObject as MediaStream;
    stream?.getTracks().forEach(track => track.stop());
    setIsCameraActive(false);
  };

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
      setImage(dataUrl);
      setFileMimeType("image/jpeg");
      stopCamera();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFile(file);
    }
  };

  const handleFile = async (file: File) => {
    setFileMimeType(file.type);
    setExtractedText(null);
    setResult(null);
    setProcessingError(null);

    // Support Word Docs
    if (file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || file.name.endsWith('.docx')) {
      try {
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        setExtractedText(result.value);
        setImage('placeholder_word'); // Use a marker for Word
        return;
      } catch (err) {
        console.error("Word extraction failed:", err);
        setProcessingError("Failed to extract text from Word document.");
      }
    }

    const reader = new FileReader();
    reader.onloadend = async () => {
      const result = reader.result as string;
      // If it's an image, optimize it. If it's a PDF, we can't easily optimize it on client side here without libraries
      if (file.type.startsWith('image/')) {
        try {
          const optimized = await optimizeImage(result);
          setImage(optimized);
        } catch (err) {
          console.error("Optimization failed:", err);
          setImage(result);
        }
      } else {
        setImage(result);
      }
    };
    reader.readAsDataURL(file);
  };

  const optimizeImage = (base64Str: string): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 1600;
        const MAX_HEIGHT = 1600;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8)); // 0.8 quality
      };
      img.src = base64Str;
    });
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('image/') || file.type === 'application/pdf' || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || file.name.endsWith('.docx'))) {
      handleFile(file);
    }
  };

  const handleProcess = async () => {
    if (!image && !extractedText) return;
    setIsProcessing(true);
    setProcessingError(null);
    setResult(null);
    try {
      const options = { useProcessedText, textFormat, extractionMode };
      let data: ProcessingResult;
      if (extractedText) {
        data = await processFormText(extractedText, options);
      } else if (image) {
        data = await processFormImage(image, fileMimeType, options);
      } else {
        throw new Error("No data to process");
      }
      setResult(data);
    } catch (error) {
      console.error("Processing Error:", error);
      let errorMessage = 'Error processing document. Please try again.';
      if (error instanceof Error && error.message.includes('Rpc failed')) {
        errorMessage = 'Network error: The document might be too complex or your connection timed out.';
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }
      setProcessingError(errorMessage);
    } finally {
      setIsProcessing(false);
    }
  };

  const generateUUID = () => {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };

  const getFullConfig = (res: ProcessingResult) => {
    const id = (res.title || 'scanned_form')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .substring(0, 32)
      .replace(/_+$/, '');
    
    // Normalize and escape title for double quotes
    const rawTitle = res.title || 'Scanned Form';
    const title = rawTitle.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/"/g, '\\"');
    
    const uuid = generateUUID();
    // Format elements with proper indentation for YAML multiline string
    // Drupal requires webform_wizard_page for the config entity export
    const elementsWithWebformWizard = res.elements.replace(/'#type': wizard_page/g, "'#type': webform_wizard_page");
    const indentedElements = elementsWithWebformWizard.split('\n').map(line => `  ${line}`).join('\n');

    return `uuid: ${uuid}
langcode: en
status: open
dependencies:
  enforced:
    module:
      - webform
open: null
close: null
weight: 0
uid: 1
template: false
archive: false
id: ${id}
title: "${title}"
description: "Form scanned and generated by AI Scanner"
category: ''
elements: |-
${indentedElements}
css: ''
javascript: ''
settings: {  }
access: {  }
handlers: {  }
variants: {  }
`;
  };

  const getDisplayOutput = () => {
    if (!result) return '';
    return exportMode === 'elements' ? result.elements : getFullConfig(result);
  };

  const copyToClipboard = () => {
    const output = getDisplayOutput();
    if (output) {
      navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const reset = () => {
    setImage(null);
    setExtractedText(null);
    setResult(null);
  };

  const ASSEMBLY_MESSAGES = [
    "Harvesting field labels from pixels...",
    "Sifting through YAML modules...",
    "Tracing conditional logic and paths...",
    "Polishing Twig templates...",
    "Calculating element weight and hierarchy...",
    "Injecting Drupal-ready field types...",
    "Assembling configuration with precision...",
    "Hand-crafting the webform container...",
    "Applying submission settings..."
  ];

  React.useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isProcessing) {
      interval = setInterval(() => {
        setLoadingMessageIndex((prev) => (prev + 1) % ASSEMBLY_MESSAGES.length);
      }, 2500);
    } else {
      setLoadingMessageIndex(0);
    }
    return () => clearInterval(interval);
  }, [isProcessing, ASSEMBLY_MESSAGES.length]);

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6 sm:space-y-8">
      <header className="text-center space-y-1 sm:space-y-2">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900 font-sans">
          Drupal Webform Scanner
        </h1>
        <p className="text-gray-500 font-sans text-base sm:text-lg">
          Transform physical forms into deployment-ready YAML configuration.
        </p>
      </header>

      <div className="grid lg:grid-cols-[1fr_400px] gap-8 items-start">
        {/* Left Column: Image Management & Settings */}
        <div className="space-y-6">
          <div 
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            className={`relative rounded-3xl border-2 border-dashed transition-all duration-300 overflow-hidden min-h-[320px] sm:aspect-[4/3] flex items-center justify-center bg-gray-50 ${
              image || isCameraActive ? 'border-transparent ring-1 ring-gray-200 shadow-xl' : 'border-gray-300 hover:border-blue-400'
            }`}
          >
            {isCameraActive ? (
              <div className="relative w-full h-full bg-black">
                <video 
                  ref={videoRef} 
                  autoPlay 
                  playsInline 
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-6 left-0 right-0 flex justify-center gap-4 px-6">
                  <button 
                    onClick={stopCamera}
                    className="p-3 bg-white/20 backdrop-blur rounded-full text-white hover:bg-white/30 transition-colors"
                  >
                    <X className="w-6 h-6" />
                  </button>
                  <button 
                    onClick={capturePhoto}
                    className="w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-2xl border-4 border-gray-200/50 active:scale-90 transition-transform"
                    id="btn-capture"
                  >
                    <div className="w-12 h-12 rounded-full border-2 border-gray-900" />
                  </button>
                </div>
                <canvas ref={canvasRef} className="hidden" />
              </div>
            ) : image ? (
              <>
                {image === 'placeholder_word' || fileMimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ? (
                  <div className="flex flex-col items-center justify-center space-y-4 p-12 text-center text-gray-500">
                    <div className="w-24 h-24 bg-blue-50 rounded-2xl flex items-center justify-center ring-8 ring-blue-50/50">
                      <FileIcon className="w-12 h-12 text-blue-500" />
                    </div>
                    <div>
                      <p className="font-bold text-gray-900">Word Document Selected</p>
                      <p className="text-sm">Ready to extract form data from .docx text.</p>
                    </div>
                  </div>
                ) : fileMimeType === 'application/pdf' ? (
                  <div className="flex flex-col items-center justify-center space-y-4 p-12 text-center text-gray-500">
                    <div className="w-24 h-24 bg-red-50 rounded-2xl flex items-center justify-center ring-8 ring-red-50/50">
                      <FileText className="w-12 h-12 text-red-500" />
                    </div>
                    <div>
                      <p className="font-bold text-gray-900">PDF Document Selected</p>
                      <p className="text-sm">Ready to analyze form data from PDF.</p>
                    </div>
                  </div>
                ) : (
                  <img src={image} alt="Form preview" className="w-full h-full object-contain" id="preview-image" />
                )}
                <button 
                  onClick={reset}
                  className="absolute top-4 right-4 p-2.5 bg-white/90 backdrop-blur-md rounded-full shadow-lg hover:bg-white transition-all scale-100 hover:scale-110"
                  id="btn-remove-image"
                >
                  <X className="w-5 h-5 text-gray-700" />
                </button>
              </>
            ) : (
              <div className="text-center p-4 sm:p-8 space-y-4 sm:space-y-6 max-w-sm">
                <div className="w-16 h-16 sm:w-20 sm:h-20 bg-blue-50 rounded-3xl flex items-center justify-center mx-auto ring-8 ring-blue-50/50">
                   <ImageIcon className="w-8 h-8 sm:w-10 sm:h-10 text-blue-500" />
                </div>
                <div className="space-y-1 sm:space-y-2">
                  <p className="text-lg sm:text-xl font-semibold text-gray-900">Scan form or document</p>
                  <p className="text-gray-500 text-sm sm:text-base">Take a picture, upload an image, PDF or Word form to convert.</p>
                </div>
                <div className="flex flex-col gap-3">
                  <button 
                    onClick={startCamera}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-gray-900 text-white rounded-xl hover:bg-black transition-all font-semibold shadow-lg active:scale-95"
                    id="btn-open-camera"
                  >
                    <Camera className="w-5 h-5" />
                    Open Camera
                  </button>
                  <div className="flex items-center gap-3 py-2">
                    <div className="h-px flex-1 bg-gray-200" />
                    <span className="text-[10px] uppercase font-bold text-gray-400 tracking-widest">OR</span>
                    <div className="h-px flex-1 bg-gray-200" />
                  </div>
                  <button 
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-white border border-gray-200 text-gray-900 rounded-xl hover:bg-gray-50 transition-all font-semibold shadow-sm active:scale-95"
                    id="btn-upload"
                  >
                    <Upload className="w-4 h-4" />
                    Upload File
                  </button>
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    className="hidden" 
                    accept="image/*,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" 
                    onChange={handleFileChange} 
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
             <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm space-y-3">
               <div className="flex items-center gap-2 text-gray-500 font-medium text-sm">
                 <Settings2 className="w-4 h-4" />
                 <span>Export Options</span>
               </div>
               <div className="flex p-1 bg-gray-100 rounded-lg">
                 <button
                   onClick={() => setExportMode('elements')}
                   className={`flex-1 px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                     exportMode === 'elements' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                   }`}
                   id="toggle-elements"
                 >
                   Elements Only
                 </button>
                 <button
                   onClick={() => setExportMode('config')}
                   className={`flex-1 px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                     exportMode === 'config' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                   }`}
                   id="toggle-config"
                 >
                   Full Config Entity
                 </button>
               </div>
             </div>

             <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm space-y-3">
               <button 
                 onClick={() => setShowAdvanced(!showAdvanced)}
                 className="flex items-center justify-between w-full text-gray-500 font-medium text-sm hover:text-gray-900 transition-colors"
               >
                 <div className="flex items-center gap-2">
                   <Settings2 className={`w-4 h-4 transition-transform ${showAdvanced ? 'rotate-180 text-blue-500' : ''}`} />
                   <span>Advanced Settings</span>
                 </div>
                 <motion.div
                   animate={{ rotate: showAdvanced ? 180 : 0 }}
                 >
                   <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                 </motion.div>
               </button>
               
               <AnimatePresence>
                 {showAdvanced && (
                   <motion.div
                     initial={{ height: 0, opacity: 0 }}
                     animate={{ height: 'auto', opacity: 1 }}
                     exit={{ height: 0, opacity: 0 }}
                     className="overflow-hidden space-y-4 pt-2"
                   >
                     <div className="flex items-center justify-between">
                       <label className="text-xs font-semibold text-gray-700 cursor-pointer" htmlFor="toggle-processed">
                         Use advanced html for text blocks
                       </label>
                       <button
                         id="toggle-processed"
                         type="button"
                         onClick={() => setUseProcessedText(!useProcessedText)}
                         className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${useProcessedText ? 'bg-blue-500' : 'bg-gray-200'}`}
                       >
                         <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${useProcessedText ? 'translate-x-5' : 'translate-x-1'}`} />
                       </button>
                     </div>

                     {useProcessedText && (
                       <div className="space-y-1.5">
                         <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                           Text Format (#format)
                         </label>
                         <input
                           type="text"
                           value={textFormat}
                           onChange={(e) => setTextFormat(e.target.value)}
                           placeholder="basic_html"
                           className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                         />
                       </div>
                     )}

                     <div className="space-y-2 pt-2 border-t border-gray-100">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                          Extraction Mode
                        </label>
                        <div className="flex p-1 bg-gray-100 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setExtractionMode('standard')}
                            className={`flex-1 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-md transition-all ${
                              extractionMode === 'standard' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-600'
                            }`}
                          >
                            Standard Form
                          </button>
                          <button
                            type="button"
                            onClick={() => setExtractionMode('flowchart')}
                            className={`flex-1 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-md transition-all ${
                              extractionMode === 'flowchart' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-600'
                            }`}
                          >
                            Flowchart
                          </button>
                        </div>
                        <p className="text-[10px] text-gray-400 italic">
                          {extractionMode === 'standard' 
                            ? "Best for static forms and documents." 
                            : "Best for diagrams and logical workflows."}
                        </p>
                      </div>
                   </motion.div>
                 )}
               </AnimatePresence>
             </div>

             <AnimatePresence>
              {image && (
                <motion.button
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  onClick={handleProcess}
                  disabled={isProcessing}
                  className="w-full bg-gray-900 text-white rounded-2xl font-bold shadow-xl hover:bg-black transition-all flex items-center justify-center gap-3 disabled:opacity-50 active:scale-[0.98] py-4"
                  id="btn-generate-yaml"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-6 h-6 animate-spin" />
                      Analyzing Document...
                    </>
                  ) : (
                    <>
                      {result ? (
                        <>
                          <Loader2 className="w-4 h-4" />
                          Redo Analysis
                        </>
                      ) : (
                        <>
                          {fileMimeType === 'application/pdf' ? (
                            <FileText className="w-6 h-6" />
                          ) : (fileMimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || image === 'placeholder_word') ? (
                            <FileIcon className="w-6 h-6" />
                          ) : (
                            <Camera className="w-6 h-6" />
                          )}
                          Process Document
                        </>
                      )}
                    </>
                  )}
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Right Column: Result Output */}
        <div className="lg:sticky lg:top-6 space-y-4">
          <div className="bg-white rounded-3xl border border-gray-200 shadow-sm flex flex-col h-[calc(100vh-200px)] min-h-[500px]">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50 rounded-t-3xl">
              <div className="flex items-center gap-2">
                <FileCode2 className="w-4 h-4 text-blue-500" />
                <span className="text-xs font-bold text-gray-500 uppercase tracking-widest font-mono">
                  {exportMode === 'elements' ? 'Form Elements' : 'Config Entity'}
                </span>
              </div>
              {result && (
                <button
                  onClick={copyToClipboard}
                  className="inline-flex items-center gap-2 px-4 py-1.5 bg-white border border-gray-200 rounded-xl text-sm font-semibold hover:bg-gray-50 transition-all shadow-sm active:scale-95"
                  id="btn-copy"
                >
                  {copied ? <Check className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
            </div>
            
            <div className="p-6 flex-1 overflow-auto bg-gray-50/30">
              <AnimatePresence mode="wait">
                {result ? (
                  <motion.div
                    key={exportMode}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-4"
                  >
                    {exportMode === 'config' && result.title && (
                      <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-100 mb-4 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-medium text-blue-600 mb-1">Detected Title</p>
                          <p className="text-sm font-bold text-gray-800">{result.title}</p>
                        </div>
                        {result.elements.includes('#states') && (
                          <span className="px-2 py-1 bg-amber-100 text-amber-700 text-[10px] font-bold rounded uppercase tracking-wider border border-amber-200">
                            Logic Detected
                          </span>
                        )}
                      </div>
                    )}
                    {exportMode === 'elements' && result.elements.includes('#states') && (
                      <div className="flex items-center gap-2 mb-4 px-3 py-2 bg-amber-50/50 border border-amber-100 rounded-lg">
                        <Settings2 className="w-4 h-4 text-amber-500" />
                        <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">Conditional logic found</span>
                      </div>
                    )}
                    <pre
                      className="font-mono text-sm text-gray-800 whitespace-pre scrollbar-hide select-all"
                      id="yaml-output"
                    >
                      {getDisplayOutput()}
                    </pre>
                  </motion.div>
                ) : processingError ? (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="h-full flex flex-col items-center justify-center space-y-4 p-6"
                  >
                    <div className="w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center text-red-500 ring-8 ring-red-50/50">
                      <X className="w-6 h-6" />
                    </div>
                    <div className="text-center space-y-2 max-w-[280px]">
                      <p className="text-gray-900 font-bold">Analysis Failed</p>
                      <p className="text-gray-500 text-sm">{processingError}</p>
                    </div>
                    <button 
                      onClick={handleProcess}
                      className="px-6 py-2 bg-gray-900 text-white rounded-xl text-sm font-semibold hover:bg-black transition-all active:scale-95 shadow-lg"
                    >
                      Retry Analysis
                    </button>
                  </motion.div>
                ) : isProcessing ? (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="h-full flex flex-col items-center justify-center space-y-6"
                  >
                    <div className="relative">
                      <Loader2 className="w-12 h-12 text-blue-500 animate-spin" />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-2 h-2 bg-blue-500 rounded-full animate-ping" />
                      </div>
                    </div>
                    <div className="text-center space-y-1">
                      <p className="text-gray-900 font-bold">Analysing Document</p>
                      <AnimatePresence mode="wait">
                        <motion.p 
                          key={loadingMessageIndex}
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -5 }}
                          className="text-blue-500 text-sm font-medium italic"
                        >
                          {ASSEMBLY_MESSAGES[loadingMessageIndex]}
                        </motion.p>
                      </AnimatePresence>
                      <p className="text-gray-400 text-[10px] uppercase tracking-widest font-bold pt-2">Running OCR & AI Mapping</p>
                    </div>
                  </motion.div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center space-y-6 opacity-40 py-10">
                    <div className="w-16 h-16 bg-gray-100 rounded-2xl flex items-center justify-center">
                      <FileCode2 className="w-8 h-8 text-gray-400" />
                    </div>
                    <div className="max-w-[240px] space-y-2">
                    <p className="text-gray-600 font-bold">Ready to Scan</p>
                      <p className="text-gray-400 text-sm">
                        Upload an image to generate your Drupal Webform configuration.
                      </p>
                    </div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>

      <footer className="text-center pt-8 border-t border-gray-100">
        <p className="text-xs text-gray-400 font-mono flex items-center justify-center gap-4">
          <span>Google Gemini AI</span>
          <span className="w-1 h-1 bg-gray-200 rounded-full" />
          <span>Drupal 9/10/11 Webform Compatible</span>
          <span className="w-1 h-1 bg-gray-200 rounded-full" />
          <span>Secure Client-Side Processing</span>
        </p>
      </footer>
    </div>
  );
}
