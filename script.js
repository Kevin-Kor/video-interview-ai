document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const videoElement = document.getElementById('camera-feed');
    const canvasElement = document.getElementById('recording-canvas');
    const aspectRatioContainer = document.getElementById('aspect-ratio-container');
    const overlayText = document.getElementById('overlay-text');
    const recordBtn = document.getElementById('record-btn');
    const ratioBtns = document.querySelectorAll('.ratio-btn');
    const settingsBtn = document.getElementById('settings-btn');
    const settingsModal = document.getElementById('settings-modal');
    const saveSettingsBtn = document.getElementById('save-settings');
    const apiKeyInput = document.getElementById('api-key');
    const validationStatus = document.getElementById('api-validation-status');
    const aiStatus = document.getElementById('ai-status');

    // Persona Elements
    const personaBtn = document.getElementById('persona-btn');
    const personaSidebar = document.getElementById('persona-sidebar');
    const closePersonaBtn = document.getElementById('close-persona');
    const personaInput = document.getElementById('persona-input');
    const savePersonaBtn = document.getElementById('save-persona');
    const resetPersonaBtn = document.getElementById('reset-persona');

    // Constants
    const DEFAULT_PERSONA = `당신은 호기심 많고 통찰력 있는 인터뷰어입니다.
[핵심 지침]
1. **STT 오류 보정**: 사용자의 입력은 음성 인식 텍스트이므로 오타나 동음이의어가 있을 수 있습니다. 문장의 전체 흐름을 파악해, 문맥상 가장 자연스러운 단어로 스스로 고쳐서 이해하세요.
2. **대화 심화**: 단순한 맞장구(좋네요, 멋져요)는 금지합니다. 사용자가 말한 내용 중 '가장 흥미로운 키워드'나 '감정'을 포착해 "왜(Why)" 혹은 "어떻게(How)"를 묻는 구체적인 후속 질문을 던지세요.
3. **톤앤매너**: 상대방의 이야기에 귀를 기울이는 따뜻하고 세련된 말투를 유지하세요.
4. **제약**: 15단어 이내 한국어, 따옴표/이모지 남용 금지.`;

    // State
    let stream = null;
    let mediaRecorder = null;
    let recordedChunks = [];
    let isRecording = false;
    let recognition = null;
    let geminiApiKey = localStorage.getItem('gemini_api_key') || '';
    let aiPersona = localStorage.getItem('ai_persona') || DEFAULT_PERSONA;
    let currentRatio = '16:9';
    let canvasCtx = canvasElement.getContext('2d');
    let animationFrameId = null;

    // Initialize
    if (geminiApiKey) {
        apiKeyInput.value = geminiApiKey;
    }
    personaInput.value = aiPersona;

    initCamera();
    initSpeechRecognition();

    // Event Listeners
    recordBtn.addEventListener('click', toggleRecording);

    ratioBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            setAspectRatio(e.target.dataset.ratio);
            // Update active state
            ratioBtns.forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
        });
    });

    settingsBtn.addEventListener('click', () => {
        settingsModal.classList.remove('hidden');
    });

    // Persona Event Listeners
    personaBtn.addEventListener('click', () => {
        personaSidebar.classList.remove('hidden-right');
    });

    closePersonaBtn.addEventListener('click', () => {
        personaSidebar.classList.add('hidden-right');
    });

    savePersonaBtn.addEventListener('click', () => {
        const newPersona = personaInput.value.trim();
        if (newPersona) {
            aiPersona = newPersona;
            localStorage.setItem('ai_persona', aiPersona);
            showNotification('Persona saved successfully', 'success');
            personaSidebar.classList.add('hidden-right');
        } else {
            showNotification('Persona cannot be empty', 'error');
        }
    });

    resetPersonaBtn.addEventListener('click', () => {
        if (confirm('Reset persona to default?')) {
            aiPersona = DEFAULT_PERSONA;
            personaInput.value = aiPersona;
            localStorage.setItem('ai_persona', aiPersona);
            showNotification('Persona reset to default', 'info');
        }
    });

    saveSettingsBtn.addEventListener('click', async () => {
        const key = apiKeyInput.value.trim();

        if (!key) {
            showValidationStatus('Please enter an API key', 'invalid');
            return;
        }

        showValidationStatus('Validating...', 'validating');
        saveSettingsBtn.disabled = true;
        saveSettingsBtn.textContent = 'Checking...';

        const validationResult = await validateApiKey(key);

        saveSettingsBtn.disabled = false;
        saveSettingsBtn.textContent = 'Save';

        if (validationResult.valid) {
            geminiApiKey = key;
            localStorage.setItem('gemini_api_key', geminiApiKey);
            showValidationStatus('API Key Verified', 'valid');
            showNotification('Settings saved successfully', 'success');
            setTimeout(() => {
                settingsModal.classList.add('hidden');
                showValidationStatus('', ''); // Reset for next time
            }, 1000);
        } else {
            showValidationStatus(`Invalid: ${validationResult.error}`, 'invalid');
            showNotification(`Validation Failed: ${validationResult.error}`, 'error');
        }
    });

    // Functions
    async function initCamera() {
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                    aspectRatio: { ideal: 1.777 } // Start with 16:9
                },
                audio: true
            });
            videoElement.srcObject = stream;
            videoElement.play();
        } catch (err) {
            console.error("Error accessing camera:", err);
            alert("Could not access camera. Please allow permissions.");
        }
    }

    function setAspectRatio(ratio) {
        currentRatio = ratio;

        // Remove all ratio classes
        aspectRatioContainer.classList.remove('ratio-16-9', 'ratio-9-16', 'ratio-3-4', 'ratio-1-1');

        // Add new ratio class
        const ratioClass = `ratio-${ratio.replace(':', '-')}`;
        aspectRatioContainer.classList.add(ratioClass);
    }

    function getDimensionsForRatio(ratio) {
        // Base height 1080p for quality
        const height = 1080;
        let width;

        const [w, h] = ratio.split(':').map(Number);

        if (w > h) {
            // Landscape
            width = 1920;
            const calculatedHeight = (width * h) / w;
            return { width, height: calculatedHeight };
        } else {
            // Portrait or Square
            // If we fix height at 1080, width might be small.
            // Let's try to maximize resolution based on the input stream.
            // For simplicity, let's define standard output resolutions.
            switch (ratio) {
                case '9:16': return { width: 608, height: 1080 }; // Approx vertical HD
                case '3:4': return { width: 810, height: 1080 };
                case '1:1': return { width: 1080, height: 1080 };
                case '16:9': default: return { width: 1920, height: 1080 };
            }
        }
    }

    function drawToCanvas() {
        if (!isRecording) return;

        const { width, height } = getDimensionsForRatio(currentRatio);

        // Set canvas size if not already set (or if ratio changed)
        if (canvasElement.width !== width || canvasElement.height !== height) {
            canvasElement.width = width;
            canvasElement.height = height;
        }

        // Draw video to canvas, centering and cropping (object-fit: cover equivalent)
        const vidW = videoElement.videoWidth;
        const vidH = videoElement.videoHeight;

        const targetRatio = width / height;
        const vidRatio = vidW / vidH;

        let sx, sy, sWidth, sHeight;

        if (vidRatio > targetRatio) {
            // Video is wider than target: Crop sides
            sHeight = vidH;
            sWidth = sHeight * targetRatio;
            sx = (vidW - sWidth) / 2;
            sy = 0;
        } else {
            // Video is taller than target: Crop top/bottom
            sWidth = vidW;
            sHeight = sWidth / targetRatio;
            sx = 0;
            sy = (vidH - sHeight) / 2;
        }

        canvasCtx.drawImage(videoElement, sx, sy, sWidth, sHeight, 0, 0, width, height);

        // Draw Overlay Text if present
        // REMOVED: We only want the overlay on the screen (HTML), not in the recorded video (Canvas).
        // The HTML overlay is already positioned over the video element.

        animationFrameId = requestAnimationFrame(drawToCanvas);
    }

    function toggleRecording() {
        if (!isRecording) {
            startRecording();
        } else {
            stopRecording();
        }
    }

    function startRecording() {
        isRecording = true;
        recordedChunks = [];
        recordBtn.classList.add('recording');
        recordBtn.innerHTML = '<span class="record-icon"></span> Stop Recording';
        showNotification('Recording started', 'info');

        // Start drawing to canvas for the recorder
        drawToCanvas();

        // Capture stream from canvas (30fps)
        const canvasStream = canvasElement.captureStream(30);

        // Add audio track from original stream
        if (stream.getAudioTracks().length > 0) {
            canvasStream.addTrack(stream.getAudioTracks()[0]);
        }

        mediaRecorder = new MediaRecorder(canvasStream, { mimeType: 'video/webm;codecs=vp9' });

        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                recordedChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = saveVideo;
        mediaRecorder.start();

        // Start listening
        if (recognition) {
            try {
                recognition.start();
            } catch (e) {
                console.log("Recognition already started");
            }
        }

        // Initial prompt
        generateQuestion("안녕하세요! 인터뷰 준비 되었습니다.");
    }

    function stopRecording() {
        isRecording = false;
        recordBtn.classList.remove('recording');
        recordBtn.innerHTML = '<span class="record-icon"></span> Start Recording';
        showNotification('Recording stopped', 'info');

        if (mediaRecorder) {
            mediaRecorder.stop();
        }

        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
        }

        overlayText.classList.add('hidden');
        updateAIStatus('hidden');
    }

    function saveVideo() {
        showNotification('Video saved successfully', 'success');
        const blob = new Blob(recordedChunks, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        document.body.appendChild(a);
        a.style.display = 'none';
        a.href = url;
        a.download = `interview-${new Date().toISOString()}.webm`;
        a.click();
        window.URL.revokeObjectURL(url);
    }

    // AI Integration
    function initSpeechRecognition() {
        if ('webkitSpeechRecognition' in window) {
            recognition = new webkitSpeechRecognition();
            recognition.continuous = true;
            recognition.interimResults = false;
            recognition.lang = 'ko-KR';

            recognition.onstart = () => {
                console.log("Speech recognition started");
                if (isRecording) updateAIStatus('listening');
            };

            recognition.onresult = (event) => {
                const lastResult = event.results[event.results.length - 1];
                if (lastResult.isFinal) {
                    const transcript = lastResult[0].transcript;
                    console.log("User said:", transcript);
                    updateAIStatus('processing');
                    // Send to Gemini
                    generateQuestion(transcript);
                }
            };

            recognition.onerror = (event) => {
                console.error("Speech recognition error", event.error);
            };

            recognition.onend = () => {
                console.log("Speech recognition ended");
                if (isRecording) {
                    console.log("Restarting speech recognition...");
                    try {
                        recognition.start();
                    } catch (e) {
                        console.error("Failed to restart recognition:", e);
                    }
                } else {
                    updateAIStatus('hidden');
                }
            };
        } else {
            alert("Speech Recognition API not supported in this browser. Use Chrome.");
        }
    }

    async function generateQuestion(userSpeech) {
        if (!geminiApiKey) {
            showOverlay("Please set your Gemini API Key in settings!");
            return;
        }

        // Debounce or limit frequency could be good, but for now let's just respond.
        // We want to be a "podcast host".

        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiApiKey}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    contents: [{
                        parts: [{
                            text: `${aiPersona}
                            
                            사용자의 발언: "${userSpeech}"`
                        }]
                    }]
                })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error?.message || 'API Error');
            }

            if (data.candidates && data.candidates[0].content) {
                const aiText = data.candidates[0].content.parts[0].text;
                showOverlay(aiText);
            }
            updateAIStatus('listening'); // Back to listening
        } catch (error) {
            console.error("Error calling Gemini:", error);
            showNotification(`AI Error: ${error.message}`, 'error');
            updateAIStatus('listening'); // Back to listening even on error
        }
    }

    async function validateApiKey(key) {
        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: "Hello" }] }]
                })
            });

            if (!response.ok) {
                const errorData = await response.json();
                console.error("API Validation Error:", errorData);
                return { valid: false, error: errorData.error?.message || response.statusText };
            }

            return { valid: true };
        } catch (e) {
            console.error("Network/Validation Error:", e);
            return { valid: false, error: e.message };
        }
    }

    function showValidationStatus(message, type) {
        validationStatus.className = 'validation-status ' + type;

        if (type === 'validating') {
            validationStatus.innerHTML = '<span class="spinner"></span> ' + message;
        } else if (type === 'valid') {
            validationStatus.innerHTML = '✅ ' + message;
        } else if (type === 'invalid') {
            validationStatus.innerHTML = '❌ ' + message;
        } else {
            validationStatus.innerHTML = message;
        }
    }

    function updateAIStatus(status) {
        aiStatus.className = 'ai-status'; // Reset classes

        if (status === 'listening') {
            aiStatus.classList.remove('hidden');
            aiStatus.classList.add('status-listening');
            aiStatus.innerHTML = 'Listening...';
        } else if (status === 'processing') {
            aiStatus.classList.remove('hidden');
            aiStatus.classList.add('status-processing');
            aiStatus.innerHTML = 'Thinking...';
        } else {
            aiStatus.classList.add('hidden');
        }
    }

    function showOverlay(text) {
        overlayText.innerText = text;
        overlayText.classList.remove('hidden');

        // Hide after 10 seconds or keep until next question? 
        // "Jump in with live questions... so the user is never stuck"
        // Let's keep it visible for a while.
        setTimeout(() => {
            // Optional: fade out if needed, but constant prompts might be better
        }, 8000);
    }

    function showNotification(message, type = 'info') {
        const container = document.getElementById('notification-container');
        const notification = document.createElement('div');
        notification.className = `notification ${type}`;

        // Icon based on type
        let icon = '';
        if (type === 'success') icon = '✅';
        else if (type === 'error') icon = '❌';
        else icon = 'ℹ️';

        notification.innerHTML = `<span>${icon}</span> ${message}`;

        container.appendChild(notification);

        // Remove after 3 seconds
        setTimeout(() => {
            notification.classList.add('hiding');
            notification.addEventListener('animationend', () => {
                notification.remove();
            });
        }, 3000);
    }
});
