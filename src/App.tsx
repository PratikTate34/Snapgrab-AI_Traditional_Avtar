import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Camera, Image as ImageIcon, Download, RefreshCcw, Loader2, Key, ArrowLeft, SwitchCamera, Wand2, ImagePlus, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenAI } from '@google/genai';

declare global {
  interface Window {
    aistudio?: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

type Screen = 'home' | 'camera' | 'options' | 'loading' | 'result';

const PROMPT_1 = `Transform this person into a South Indian traditional look.

Preserve 100% facial identity (same face structure, skin tone, expression).

Apply a stylized cartoon caricature look (soft painterly, not photorealistic).

Use a different natural pose each time (random pose such as standing, slight turn, walking, relaxed pose, or namaste). 
Do not repeat the same pose. Show mid/full body.

CRITICAL COMPOSITION INSTRUCTION: 
Zoom out and leave a large amount of empty space (headroom) above the person's head. The character must be positioned lower in the frame so the top 20% of the image is just background.

Outfit (match according to gender automatically):
- male: white veshti with golden border, white shirt, golden angavastram
- female: traditional white saree with golden border, elegant blouse, subtle gold jewelry

Add subtle tilak/bindi, keep hair same.

Background: South Indian temple setting.

Lighting: soft cinematic illustration lighting.

Style: ultra-detailed digital painting, stylized illustration.

One character only, single image output, no multiple variations, no duplicates.`;

const PROMPT_2 = `Transform the person into a South Indian cultural character in a stylized cartoon caricature style.

Preserve 100% facial identity (same face structure, skin tone, expression, hairstyle). Do not modify or distort the face.

Gender Handling:
Adapt outfit based on gender.

Outfit (STRICT AND CONSISTENT):

For male:
A properly dressed South Indian outfit with:
- A FULL BLACK shirt (no patterns, no color variation)
- A traditional WHITE veshti/dhoti with GOLDEN BORDER (kasavu style)
- A traditional angavastram draped over ONE shoulder

Accessories (MANDATORY for male):
- A gold chain around the neck
- A wrist watch
- A ring

The veshti must always be pure white with a golden border.

For female:
A properly draped traditional saree with blouse, clean and single color.

Pose:
Simple natural standing pose, slight body angle, both hands visible.

CRITICAL COMPOSITION INSTRUCTION: 
Zoom out and leave a large amount of empty space (headroom) above the person's head. The character must be positioned lower in the frame so the top 20% of the image is just background.

Face:
Add subtle tilak/bindi. Keep hair same.

Body:
Correct human anatomy only.

Background (SMART RANDOM):
Use a South Indian natural environment, but vary the background each time.

Possible backgrounds include:
- Lush green fields
- River or backwaters
- Beach with sand and waves
- Village pathway with trees
- Garden or plantation area
- Hills with greenery

Choose ONLY ONE type per image and keep it simple.

The background must be:
- In the SAME cartoon illustration style as the character
- Clean and minimal
- Slightly blurred or simplified
- No extra props, animals, or objects

Style:
High-quality cartoon caricature, clean lines, soft painterly shading.

Lighting:
Natural sunlight.

Important:
- Do NOT repeat the same background every time
- Do NOT always use coconut trees
- Keep variation natural and balanced
- Entire image must stay in cartoon style`;

export default function App() {
  const [hasKey, setHasKey] = useState(false);
  const [checkingKey, setCheckingKey] = useState(true);

  const [currentScreen, setCurrentScreen] = useState<Screen>('home');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [generatedImage, setGeneratedImage] = useState<string | null>(null);
  const [originalGeneratedImage, setOriginalGeneratedImage] = useState<string | null>(null);
  const [hasOverlay, setHasOverlay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const videoCallbackRef = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node;
    if (node && streamRef.current) {
      node.srcObject = streamRef.current;
    }
  }, []);

  useEffect(() => {
    const checkKey = async () => {
      if (window.aistudio?.hasSelectedApiKey) {
        const has = await window.aistudio.hasSelectedApiKey();
        setHasKey(has);
      } else {
        setHasKey(true); // Fallback if not in AI Studio
      }
      setCheckingKey(false);
    };
    checkKey();
  }, []);

  const handleSelectKey = async () => {
    if (window.aistudio?.openSelectKey) {
      await window.aistudio.openSelectKey();
      setHasKey(true); // Assume success to mitigate race condition
    }
  };

  const startCamera = async (mode: 'user' | 'environment' = facingMode) => {
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } } 
      });
      streamRef.current = stream;
      setFacingMode(mode);
      setCurrentScreen('camera');
      setError(null);
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Error accessing camera:", err);
      setError("Could not access camera. Please allow camera permissions or upload a photo instead.");
    }
  };

  const flipCamera = () => {
    startCamera(facingMode === 'user' ? 'environment' : 'user');
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  };

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      
      const ctx = canvas.getContext('2d');
      if (ctx) {
        if (facingMode === 'user') {
          // Mirror the image horizontally to match the preview for front camera
          ctx.translate(canvas.width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.8);
        setCapturedImage(imageDataUrl);
        stopCamera();
        setCurrentScreen('options');
      }
    }
  };

  const generateImage = async (prompt: string) => {
    if (!capturedImage) return;
    
    setCurrentScreen('loading');
    setError(null);

    try {
      const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        throw new Error("API key is missing");
      }
      
      // Always create a fresh instance
      const ai = new GoogleGenAI({ apiKey });

      const base64Data = capturedImage.split(',')[1];
      const mimeType = capturedImage.split(';')[0].split(':')[1];

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-image-preview',
        contents: {
          parts: [
            {
              inlineData: {
                data: base64Data,
                mimeType: mimeType,
              },
            },
            {
              text: prompt,
            },
          ],
        },
        config: {
          imageConfig: {
            aspectRatio: "9:16",
            imageSize: "4K"
          }
        }
      });

      let generatedBase64 = '';
      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          generatedBase64 = part.inlineData.data;
          break;
        }
      }

      if (!generatedBase64) {
        throw new Error('No image generated');
      }

      const finalDataUrl = `data:image/jpeg;base64,${generatedBase64}`;
      setGeneratedImage(finalDataUrl);
      setOriginalGeneratedImage(finalDataUrl);
      setHasOverlay(false);
      setCurrentScreen('result');
    } catch (err: any) {
      console.error("Generation error:", err);
      
      if (err.message?.includes("Requested entity was not found")) {
        setHasKey(false);
        setError("API Key error. Please select your API key again.");
        setCurrentScreen('home');
        return;
      }
      
      setError(err.message || "An error occurred during generation.");
      setCurrentScreen('options'); // Go back to options on error
    }
  };

  const resetApp = () => {
    setCapturedImage(null);
    setGeneratedImage(null);
    setOriginalGeneratedImage(null);
    setHasOverlay(false);
    setError(null);
    setCurrentScreen('home');
  };

  const applyUserOverlay = (overlaySrc: string) => {
    if (!originalGeneratedImage) return;
    
    const baseImg = new Image();
    baseImg.crossOrigin = "anonymous";
    baseImg.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = baseImg.width;
      canvas.height = baseImg.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      
      // Draw original image
      ctx.drawImage(baseImg, 0, 0);
      
      // Draw user overlay
      const overlayImg = new Image();
      overlayImg.crossOrigin = "anonymous";
      overlayImg.onload = () => {
        ctx.drawImage(overlayImg, 0, 0, canvas.width, canvas.height);
        setGeneratedImage(canvas.toDataURL('image/jpeg', 0.9));
        setHasOverlay(true);
        // Reset file input so the same file can be selected again if removed
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      overlayImg.src = overlaySrc;
    };
    baseImg.src = originalGeneratedImage;
  };

  const handleOverlayUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
      const overlayDataUrl = event.target?.result as string;
      applyUserOverlay(overlayDataUrl);
    };
    reader.readAsDataURL(file);
  };

  const removeOverlay = () => {
    if (originalGeneratedImage) {
      setGeneratedImage(originalGeneratedImage);
      setHasOverlay(false);
    }
  };

  const downloadImage = () => {
    if (generatedImage) {
      const link = document.createElement('a');
      link.href = generatedImage;
      link.download = `ai-photobooth-${Date.now()}.jpg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  if (checkingKey) {
    return (
      <div className="min-h-screen bg-[#1a1512] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-amber-500 animate-spin" />
      </div>
    );
  }

  if (!hasKey) {
    return (
      <div className="h-[100dvh] w-full bg-[#1a1512] text-amber-50 flex flex-col items-center justify-center p-6 text-center relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-amber-900/20 via-[#1a1512] to-orange-900/20 z-0" />
        <div className="z-10 max-w-md">
          <div className="w-20 h-20 bg-amber-500/10 rounded-3xl flex items-center justify-center mx-auto mb-8 backdrop-blur-sm border border-amber-500/20 shadow-2xl">
            <Key className="w-10 h-10 text-amber-400" />
          </div>
          <h1 className="text-4xl font-serif font-bold mb-4">High-Quality AI Model</h1>
          <p className="text-amber-200/70 mb-8 font-sans">
            To generate high-quality, accurate character transformations, this app uses the advanced <strong>Gemini 3.1 Flash Image</strong> model. 
            <br/><br/>
            Please select a paid Google Cloud API key to continue.
            <br/><br/>
            <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" rel="noreferrer" className="text-amber-400 hover:text-amber-300 underline transition-colors">Learn more about billing</a>
          </p>
          <button
            onClick={handleSelectKey}
            className="w-full bg-gradient-to-r from-amber-500 to-orange-600 text-white font-sans font-semibold text-lg py-4 px-8 rounded-2xl hover:opacity-90 transition-all active:scale-95 shadow-[0_0_40px_rgba(245,158,11,0.2)]"
          >
            Select API Key
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-[#1a1512] text-amber-50 font-sans flex flex-col overflow-hidden">
      <AnimatePresence mode="wait">
        
        {currentScreen === 'home' && (
          <motion.div 
            key="home"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col items-center justify-center p-6 relative h-full"
          >
            <div className="absolute inset-0 bg-gradient-to-br from-amber-900/20 via-[#1a1512] to-orange-900/20 z-0" />
            <div className="z-10 text-center max-w-2xl w-full px-4">
              <div className="w-16 h-16 md:w-20 md:h-20 bg-amber-500/10 rounded-3xl flex items-center justify-center mx-auto mb-6 md:mb-8 backdrop-blur-sm border border-amber-500/20 shadow-2xl">
                <Camera className="w-8 h-8 md:w-10 md:h-10 text-amber-400" />
              </div>
              <h1 className="text-4xl md:text-6xl lg:text-7xl font-serif font-bold mb-4 md:mb-6 tracking-tight bg-gradient-to-r from-amber-100 to-amber-400 bg-clip-text text-transparent">
                AI Photo Booth
              </h1>
              <p className="text-amber-200/70 mb-8 md:mb-12 text-base md:text-xl max-w-lg mx-auto">
                Transform your photos into stunning South Indian traditional and cultural artworks.
              </p>
              
              {error && (
                <div className="bg-red-500/10 border border-red-500/50 text-red-400 p-4 rounded-xl mb-8 text-sm max-w-md mx-auto">
                  {error}
                </div>
              )}

              <div className="flex flex-col items-center justify-center gap-4 max-w-sm mx-auto">
                <button 
                  onClick={() => startCamera()}
                  className="w-full bg-gradient-to-r from-amber-500 to-orange-600 text-white font-semibold text-lg py-4 px-8 rounded-2xl hover:opacity-90 transition-all active:scale-95 shadow-[0_0_40px_rgba(245,158,11,0.2)]"
                >
                  Start Photo Booth
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {currentScreen === 'camera' && (
          <motion.div 
            key="camera"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.05 }}
            className="flex-1 flex flex-col bg-[#1a1512] relative p-4 md:p-8 h-full"
          >
            <div className="w-full max-w-5xl mx-auto flex items-center justify-between mb-4 md:mb-6 shrink-0">
              <button 
                onClick={resetApp}
                className="w-12 h-12 bg-white/5 rounded-full flex items-center justify-center active:scale-90 transition-all hover:bg-white/10 border border-white/10"
              >
                <ArrowLeft className="w-6 h-6 text-white" />
              </button>
              <h2 className="text-xl md:text-2xl font-serif font-bold text-amber-50">Take Photo</h2>
              <button 
                onClick={flipCamera}
                className="w-12 h-12 bg-white/5 rounded-full flex items-center justify-center active:scale-90 transition-all hover:bg-white/10 border border-white/10"
              >
                <SwitchCamera className="w-6 h-6 text-white" />
              </button>
            </div>

            <div className="flex-1 w-full flex items-center justify-center min-h-0 py-2">
              <div className="relative h-full aspect-[9/16] rounded-[2rem] overflow-hidden bg-black shadow-2xl border border-white/10 flex items-center justify-center shrink-0">
                <video 
                  ref={videoCallbackRef} 
                  autoPlay 
                  playsInline 
                  muted 
                  style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }}
                  className="absolute inset-0 w-full h-full object-cover z-0"
                />
                
                {/* Safe Capture Area Guide */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10 p-6 md:p-10">
                  <div className="w-full h-[80%] border-2 border-white/20 rounded-[2rem] relative">
                    {/* Corner accents */}
                    <div className="absolute -top-[2px] -left-[2px] w-8 h-8 border-t-4 border-l-4 border-amber-500 rounded-tl-[2rem]" />
                    <div className="absolute -top-[2px] -right-[2px] w-8 h-8 border-t-4 border-r-4 border-amber-500 rounded-tr-[2rem]" />
                    <div className="absolute -bottom-[2px] -left-[2px] w-8 h-8 border-b-4 border-l-4 border-amber-500 rounded-bl-[2rem]" />
                    <div className="absolute -bottom-[2px] -right-[2px] w-8 h-8 border-b-4 border-r-4 border-amber-500 rounded-br-[2rem]" />
                  </div>
                </div>

                <div className="absolute top-6 left-0 right-0 flex justify-center pointer-events-none z-20">
                  <div className="bg-black/60 backdrop-blur-md px-4 py-2 rounded-full text-xs font-medium border border-white/10 text-white shadow-xl flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                    Position face in frame
                  </div>
                </div>
              </div>
            </div>
            
            <div className="h-24 md:h-32 flex items-center justify-center mt-4 shrink-0 pb-safe">
              <button 
                onClick={capturePhoto}
                className="w-20 h-20 md:w-24 md:h-24 rounded-full border-[4px] border-amber-500/30 flex items-center justify-center active:scale-90 transition-all shadow-[0_0_30px_rgba(245,158,11,0.2)] hover:border-amber-500/50 group"
              >
                <div className="w-16 h-16 md:w-20 md:h-20 bg-gradient-to-br from-amber-400 to-orange-500 rounded-full shadow-inner group-hover:scale-95 transition-transform" />
              </button>
            </div>
            
            <canvas ref={canvasRef} className="hidden" />
          </motion.div>
        )}

        {currentScreen === 'options' && (
          <motion.div 
            key="options"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="flex-1 flex flex-col p-4 md:p-8 max-w-5xl mx-auto w-full h-full"
          >
            <div className="flex items-center justify-between mb-6 md:mb-10 mt-2 md:mt-4 shrink-0">
              <button 
                onClick={() => startCamera()}
                className="w-10 h-10 md:w-12 md:h-12 bg-white/5 rounded-full flex items-center justify-center border border-white/10 hover:bg-white/10 transition-colors"
              >
                <ArrowLeft className="w-5 h-5 md:w-6 md:h-6" />
              </button>
              <h2 className="text-2xl md:text-4xl font-serif font-bold">Choose Style</h2>
              <div className="w-10 md:w-12" /> {/* Spacer for centering */}
            </div>

            <div className="flex-1 flex flex-col items-center justify-center min-h-0 w-full pb-4 md:pb-8">
              <div className="flex-1 relative flex items-center justify-center min-h-0 w-full mb-6">
                {capturedImage && (
                  <img 
                    src={capturedImage} 
                    alt="Captured" 
                    className="max-w-full max-h-full object-contain rounded-3xl shadow-2xl border border-white/10"
                  />
                )}
              </div>

              <div className="w-full max-w-md flex flex-col justify-center shrink-0">
                {error && (
                  <div className="bg-red-500/10 border border-red-500/50 text-red-400 p-4 rounded-xl mb-4 text-sm text-center">
                    {error}
                  </div>
                )}

                <div className="space-y-3 md:space-y-4 w-full">
                  <button 
                    onClick={() => generateImage(PROMPT_1)}
                    className="w-full bg-gradient-to-r from-amber-500 to-orange-600 text-white font-medium text-base md:text-lg py-4 px-6 rounded-2xl hover:opacity-90 transition-opacity active:scale-95 flex items-center justify-between group shadow-lg shadow-orange-900/20"
                  >
                    <span>Traditional Temple Look</span>
                    <ImageIcon className="w-5 h-5 opacity-50 group-hover:opacity-100 transition-opacity" />
                  </button>
                  
                  <button 
                    onClick={() => generateImage(PROMPT_2)}
                    className="w-full bg-gradient-to-r from-stone-700 to-stone-900 text-white font-medium text-base md:text-lg py-4 px-6 rounded-2xl hover:opacity-90 transition-opacity active:scale-95 flex items-center justify-between group shadow-lg shadow-black/20"
                  >
                    <span>Stylish Cultural Look</span>
                    <ImageIcon className="w-5 h-5 opacity-50 group-hover:opacity-100 transition-opacity" />
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {currentScreen === 'loading' && (
          <motion.div 
            key="loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col items-center justify-center p-6 relative"
          >
            <div className="absolute inset-0 bg-gradient-to-b from-[#1a1512] to-black z-0" />
            <div className="z-10 flex flex-col items-center">
              <div className="relative w-24 h-24 mb-8">
                <div className="absolute inset-0 border-4 border-amber-500/20 rounded-full" />
                <motion.div 
                  className="absolute inset-0 border-4 border-t-amber-500 border-r-transparent border-b-transparent border-l-transparent rounded-full"
                  animate={{ rotate: 360 }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <ImageIcon className="w-8 h-8 text-amber-500/50 animate-pulse" />
                </div>
              </div>
              <h3 className="text-2xl md:text-4xl font-serif font-bold mb-3 text-center">Generating Magic...</h3>
              <p className="text-amber-200/70 text-center max-w-sm md:text-lg">
                Our AI is painting your portrait. This usually takes 10-15 seconds.
              </p>
            </div>
          </motion.div>
        )}

        {currentScreen === 'result' && (
          <motion.div 
            key="result"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col bg-[#1a1512] relative h-full"
          >
            <div className="flex-1 flex flex-col md:flex-row p-4 md:p-8 gap-6 min-h-0 w-full max-w-6xl mx-auto">
              {/* Image Container */}
              <div className="flex-1 relative flex items-center justify-center min-h-0 w-full">
                {generatedImage && (
                  <img 
                    src={generatedImage} 
                    alt="Generated Artwork" 
                    className="max-w-full max-h-full object-contain rounded-3xl shadow-2xl border border-white/10"
                  />
                )}
              </div>
              
              {/* Overlay Options Card */}
              <div className="w-full md:w-80 lg:w-96 bg-white/5 border border-white/10 rounded-3xl p-6 flex flex-col gap-4 shrink-0 shadow-xl mx-auto md:mx-0 self-center">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center">
                    <Wand2 className="w-5 h-5 text-amber-400" />
                  </div>
                  <h3 className="text-xl font-serif font-bold text-amber-50">Custom Overlay</h3>
                </div>
                <p className="text-sm text-amber-200/70 mb-2">
                  Upload your own transparent PNG frame or overlay to add to the generated artwork.
                </p>
                
                <input 
                  type="file" 
                  accept="image/png, image/jpeg" 
                  ref={fileInputRef} 
                  onChange={handleOverlayUpload} 
                  className="hidden" 
                />

                {!hasOverlay ? (
                  <button 
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full bg-white/10 hover:bg-white/20 text-white font-medium py-3 px-4 rounded-xl transition-colors active:scale-95 flex items-center justify-center gap-2 border border-white/10"
                  >
                    <ImagePlus className="w-5 h-5" />
                    <span>Upload Custom Overlay</span>
                  </button>
                ) : (
                  <button 
                    onClick={removeOverlay}
                    className="w-full bg-red-500/10 hover:bg-red-500/20 text-red-400 font-medium py-3 px-4 rounded-xl transition-colors active:scale-95 flex items-center justify-center gap-2 border border-red-500/20"
                  >
                    <X className="w-5 h-5" />
                    <span>Remove Overlay</span>
                  </button>
                )}
              </div>
            </div>
            
            {/* Bottom Actions */}
            <div className="bg-[#1a1512] border-t border-white/5 p-4 md:p-6 pb-safe shrink-0 z-10">
              <div className="max-w-2xl mx-auto flex flex-col sm:flex-row gap-4 w-full">
                <button 
                  onClick={resetApp}
                  className="w-full sm:flex-1 bg-white/5 text-white font-medium py-4 px-6 rounded-2xl hover:bg-white/10 transition-colors active:scale-95 flex items-center justify-center gap-2 border border-white/10"
                >
                  <RefreshCcw className="w-5 h-5" />
                  <span>Start Over</span>
                </button>
                <button 
                  onClick={downloadImage}
                  className="w-full sm:flex-1 bg-gradient-to-r from-amber-500 to-orange-600 text-white font-medium py-4 px-6 rounded-2xl hover:opacity-90 transition-colors active:scale-95 flex items-center justify-center gap-2 shadow-[0_0_30px_rgba(245,158,11,0.2)]"
                >
                  <Download className="w-5 h-5" />
                  <span>Save Photo</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
