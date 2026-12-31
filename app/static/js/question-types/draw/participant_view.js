/**
 * Draw question type - Participant view
 * Compact: small picture + submit. Full screen: draw, eraser, exit, submit.
 * Only the final composited drawing is stored.
 */

var QuestionTypes = QuestionTypes || {};
QuestionTypes.Draw = QuestionTypes.Draw || {};

QuestionTypes.Draw.ParticipantView = (function() {
    const Common = QuestionTypes.Common;
    window.drawQuestionDrafts = window.drawQuestionDrafts || {};

    function normalizeUrl(url) {
        if (!url) return '';
        if (window.UrlUtils && window.UrlUtils.normalizeMediaUrl) {
            return window.UrlUtils.normalizeMediaUrl(url);
        }
        if (window.appUrl && url.charAt(0) === '/') {
            return window.appUrl(url);
        }
        return url;
    }

    function resolveImageSrc(question, element) {
        let imageSrc = null;
        if (question) {
            const properties = question.properties || {};
            imageSrc = properties.media_url ||
                (properties.file_name ? '/api/media/serve/' + properties.file_name : null) ||
                (properties.filename ? '/api/media/serve/' + properties.filename : null) ||
                question.src ||
                (question.filename ? '/api/media/serve/' + question.filename : null);
        }
        if (!imageSrc && element) {
            imageSrc = element.image_src || element.src;
        }
        return imageSrc ? normalizeUrl(imageSrc) : '';
    }

    function questionConfig(question, element) {
        const fromQuestion = (question && question.question_config) || {};
        const fromElement = (element && element.question_config) || {};
        return {
            draw_background: fromQuestion.draw_background || fromElement.draw_background || '',
            draw_background_image: fromQuestion.draw_background_image || fromElement.draw_background_image || ''
        };
    }

    function createBlankDataUrl(width, height) {
        const canvas = document.createElement('canvas');
        canvas.width = width || 1200;
        canvas.height = height || 900;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/png');
    }

    function resolveDrawBackground(question, element) {
        const config = questionConfig(question, element);
        const mode = config.draw_background || '';
        const picture = config.draw_background_image ? normalizeUrl(config.draw_background_image) : '';
        if (mode === 'blank') {
            return { mode: 'blank', src: createBlankDataUrl() };
        }
        if (mode === 'picture') {
            return { mode: 'picture', src: picture };
        }
        const fallbackPicture = resolveImageSrc(question, element);
        if (fallbackPicture) {
            return { mode: 'picture', src: fallbackPicture };
        }
        return { mode: 'blank', src: createBlankDataUrl() };
    }

    function getDraft(questionId) {
        const draft = window.drawQuestionDrafts[questionId];
        if (!draft) return null;
        if (typeof draft === 'string') return { composite: draft, ink: null };
        return draft;
    }

    function getDraftComposite(questionId) {
        const draft = getDraft(questionId);
        return draft && draft.composite ? draft.composite : null;
    }

    function setDraft(questionId, composite, ink) {
        if (!questionId) return;
        if (composite) {
            window.drawQuestionDrafts[questionId] = { composite: composite, ink: ink || null };
        } else {
            delete window.drawQuestionDrafts[questionId];
        }
    }

    function closeFullscreen(questionId) {
        const overlay = document.getElementById('draw-fullscreen-' + questionId);
        if (overlay) overlay.remove();
        document.body.style.overflow = '';
    }

    function exportDrawing(bgCanvas, inkCanvas) {
        const out = document.createElement('canvas');
        out.width = bgCanvas.width;
        out.height = bgCanvas.height;
        const ctx = out.getContext('2d');
        ctx.drawImage(bgCanvas, 0, 0);
        ctx.drawImage(inkCanvas, 0, 0);
        return out.toDataURL('image/png');
    }

    function loadImage(src) {
        return new Promise(function (resolve, reject) {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = function () { resolve(img); };
            img.onerror = function () { reject(new Error('Could not load draw image')); };
            img.src = src;
        });
    }

    function openFullscreen(options) {
        const questionId = options.questionId;
        const imageSrc = options.imageSrc;
        const submitted = !!options.submitted;
        const onSubmit = options.onSubmit;
        const onPreviewUpdate = options.onPreviewUpdate;

        closeFullscreen(questionId);

        const overlay = document.createElement('div');
        overlay.id = 'draw-fullscreen-' + questionId;
        overlay.style.cssText = 'position:fixed;inset:0;background:#111;z-index:200000;display:flex;flex-direction:column;';
        document.body.style.overflow = 'hidden';

        const toolbar = document.createElement('div');
        toolbar.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:0.75rem;padding:0.75rem;background:#222;flex-shrink:0;flex-wrap:wrap;';

        function makeToolButton(label, active) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.style.cssText = 'padding:0.6rem 1rem;border:none;border-radius:6px;font-size:1rem;font-weight:600;cursor:pointer;color:white;background:' + (active ? '#2196F3' : '#555') + ';';
            return btn;
        }

        const drawBtn = makeToolButton('Draw', true);
        const eraserBtn = makeToolButton('Eraser', false);
        const exitBtn = makeToolButton('Exit full screen', false);
        exitBtn.style.background = '#666';
        const submitBtn = makeToolButton(submitted ? 'Submitted' : 'Submit', false);
        submitBtn.className = 'submit-answer-btn';
        submitBtn.dataset.questionId = questionId;
        submitBtn.dataset.answerType = 'draw';
        submitBtn.style.background = submitted ? '#9e9e9e' : '#4CAF50';
        submitBtn.disabled = submitted;

        toolbar.appendChild(drawBtn);
        toolbar.appendChild(eraserBtn);
        toolbar.appendChild(exitBtn);
        if (!submitted) toolbar.appendChild(submitBtn);
        overlay.appendChild(toolbar);

        const stage = document.createElement('div');
        stage.style.cssText = 'flex:1;display:flex;align-items:center;justify-content:center;overflow:hidden;touch-action:none;';
        overlay.appendChild(stage);

        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'max-width:100%;max-height:100%;touch-action:none;background:white;cursor:crosshair;';
        stage.appendChild(canvas);
        document.body.appendChild(overlay);

        let tool = 'draw';
        let drawing = false;
        let lastPoint = null;
        const bgCanvas = document.createElement('canvas');
        const inkCanvas = document.createElement('canvas');

        function setTool(next) {
            tool = next;
            drawBtn.style.background = tool === 'draw' ? '#2196F3' : '#555';
            eraserBtn.style.background = tool === 'eraser' ? '#2196F3' : '#555';
        }

        drawBtn.onclick = function () { setTool('draw'); };
        eraserBtn.onclick = function () { setTool('eraser'); };
        exitBtn.onclick = function () {
            if (!submitted) {
                const dataUrl = exportDrawing(bgCanvas, inkCanvas);
                setDraft(questionId, dataUrl, inkCanvas.toDataURL('image/png'));
                if (onPreviewUpdate) onPreviewUpdate(dataUrl);
            }
            closeFullscreen(questionId);
        };

        function canvasPoint(event) {
            const rect = canvas.getBoundingClientRect();
            const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
            const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
            return { x: x, y: y };
        }

        function strokeTo(point) {
            const ink = inkCanvas.getContext('2d');
            const lineWidth = Math.max(4, Math.round(Math.min(inkCanvas.width, inkCanvas.height) * 0.012));
            ink.lineCap = 'round';
            ink.lineJoin = 'round';
            ink.lineWidth = tool === 'eraser' ? lineWidth * 2.5 : lineWidth;
            if (tool === 'eraser') {
                ink.globalCompositeOperation = 'destination-out';
                ink.strokeStyle = 'rgba(0,0,0,1)';
            } else {
                ink.globalCompositeOperation = 'source-over';
                ink.strokeStyle = '#111111';
            }
            ink.beginPath();
            if (lastPoint) {
                ink.moveTo(lastPoint.x, lastPoint.y);
            } else {
                ink.moveTo(point.x, point.y);
            }
            ink.lineTo(point.x, point.y);
            ink.stroke();
            lastPoint = point;
            paintVisible();
        }

        function paintVisible() {
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(bgCanvas, 0, 0);
            ctx.drawImage(inkCanvas, 0, 0);
        }

        function persistDraft() {
            if (submitted) return;
            const dataUrl = exportDrawing(bgCanvas, inkCanvas);
            setDraft(questionId, dataUrl, inkCanvas.toDataURL('image/png'));
            if (onPreviewUpdate) onPreviewUpdate(dataUrl);
        }

        canvas.addEventListener('pointerdown', function (event) {
            if (submitted) return;
            event.preventDefault();
            canvas.setPointerCapture(event.pointerId);
            drawing = true;
            lastPoint = null;
            strokeTo(canvasPoint(event));
        });
        canvas.addEventListener('pointermove', function (event) {
            if (!drawing || submitted) return;
            event.preventDefault();
            strokeTo(canvasPoint(event));
        });
        function endStroke(event) {
            if (!drawing) return;
            drawing = false;
            lastPoint = null;
            persistDraft();
            try { canvas.releasePointerCapture(event.pointerId); } catch (e) {}
        }
        canvas.addEventListener('pointerup', endStroke);
        canvas.addEventListener('pointercancel', endStroke);

        submitBtn.onclick = function () {
            if (submitted || !onSubmit) return;
            const dataUrl = exportDrawing(bgCanvas, inkCanvas);
            setDraft(questionId, dataUrl, inkCanvas.toDataURL('image/png'));
            onSubmit(dataUrl, null);
            closeFullscreen(questionId);
        };

        loadImage(imageSrc).then(function (img) {
            const width = img.naturalWidth || img.width;
            const height = img.naturalHeight || img.height;
            canvas.width = width;
            canvas.height = height;
            bgCanvas.width = width;
            bgCanvas.height = height;
            inkCanvas.width = width;
            inkCanvas.height = height;
            bgCanvas.getContext('2d').drawImage(img, 0, 0, width, height);

            const draft = getDraft(questionId);
            if (draft && draft.ink) {
                return loadImage(draft.ink).then(function (inkImg) {
                    inkCanvas.getContext('2d').drawImage(inkImg, 0, 0, width, height);
                    paintVisible();
                });
            }
            if (draft && draft.composite) {
                return loadImage(draft.composite).then(function (draftImg) {
                    // Submitted drawings are stored as the final composite only.
                    bgCanvas.getContext('2d').drawImage(draftImg, 0, 0, width, height);
                    paintVisible();
                });
            }
            paintVisible();
        }).catch(function () {
            const msg = document.createElement('div');
            msg.textContent = 'Image not available';
            msg.style.cssText = 'color:white;padding:2rem;';
            stage.appendChild(msg);
        });
    }

    function render(container, element, options) {
        const questionId = element.question_id || element.parent_id;
        const question = options.question || null;
        const questionTitle = options.questionTitle || '';
        const submittedAnswer = options.submittedAnswer || null;
        const submitAnswerCallback = options.submitAnswerCallback || null;
        const insideContainer = options.insideContainer !== undefined ? options.insideContainer : true;
        const width = options.width || element.width || 380;
        const height = options.height || element.height || 280;
        const isEditor = !!options.isEditor;
        const background = resolveDrawBackground(question, element);
        const imageSrc = background.src;

        const { outerContainer, innerContainer } = Common.createParticipantContainer(
            questionId, questionTitle, width, height, insideContainer, submittedAnswer
        );

        const contentArea = document.createElement('div');
        contentArea.style.cssText = 'flex: 1; display: flex; flex-direction: column; gap: 0.5rem; overflow: hidden; min-height: 0;';

        if (!imageSrc) {
            const noImageMsg = document.createElement('div');
            noImageMsg.textContent = 'Choose a background picture for this drawing';
            noImageMsg.style.cssText = 'color: #666; font-style: italic; text-align: center; padding: 1rem;';
            contentArea.appendChild(noImageMsg);
            innerContainer.appendChild(contentArea);
            container.appendChild(outerContainer);
            return;
        }

        const submittedSrc = submittedAnswer && submittedAnswer.answer ? String(submittedAnswer.answer) : '';
        if (submittedSrc) {
            setDraft(questionId, submittedSrc, null);
        }

        const preview = document.createElement('img');
        preview.alt = 'Drawing';
        preview.className = 'draw-preview-image';
        preview.src = submittedSrc || getDraftComposite(questionId) || imageSrc;
        preview.style.cssText = 'max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; border: 2px solid #2196F3; border-radius: 4px; cursor: pointer; background: white;';
        if (submittedAnswer) {
            preview.style.borderColor = '#9e9e9e';
            preview.style.opacity = '0.85';
            preview.style.cursor = 'default';
        }

        const previewWrap = document.createElement('div');
        previewWrap.style.cssText = 'flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden;';
        previewWrap.appendChild(preview);
        contentArea.appendChild(previewWrap);

        function updatePreview(dataUrl) {
            if (!dataUrl) return;
            const livePreview = document.querySelector('#question-' + questionId + ' .draw-preview-image');
            if (livePreview) livePreview.src = dataUrl;
            else preview.src = dataUrl;
        }

        function submitDrawing(dataUrl, buttonElement) {
            if (!dataUrl) return;
            if (isEditor) {
                alert('Submit clicked (editor mode)');
                return;
            }
            if (submitAnswerCallback) {
                submitAnswerCallback(questionId, 'draw', buttonElement, dataUrl);
            }
        }

        preview.onclick = function () {
            if (submittedAnswer) return;
            openFullscreen({
                questionId: questionId,
                imageSrc: imageSrc,
                submitted: false,
                onPreviewUpdate: updatePreview,
                onSubmit: submitDrawing
            });
        };

        if (!submittedAnswer) {
            const submitBtn = document.createElement('button');
            submitBtn.type = 'button';
            submitBtn.className = 'submit-answer-btn';
            submitBtn.dataset.questionId = questionId;
            submitBtn.dataset.answerType = 'draw';
            submitBtn.textContent = 'Submit';
            submitBtn.style.cssText = 'padding: 0.5rem 1rem; background: #4CAF50; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 0.9rem; font-weight: 500; align-self: flex-start;';
            submitBtn.onclick = function () {
                const dataUrl = getDraftComposite(questionId);
                if (!dataUrl) {
                    // Submit the background if they have not drawn yet.
                    loadImage(imageSrc).then(function (img) {
                        const canvas = document.createElement('canvas');
                        canvas.width = img.naturalWidth || img.width;
                        canvas.height = img.naturalHeight || img.height;
                        canvas.getContext('2d').drawImage(img, 0, 0);
                        const exported = canvas.toDataURL('image/png');
                        setDraft(questionId, exported, null);
                        updatePreview(exported);
                        submitDrawing(exported, submitBtn);
                    }).catch(function () {});
                    return;
                }
                submitDrawing(dataUrl, submitBtn);
            };
            contentArea.appendChild(submitBtn);
        } else {
            const submittedMsg = document.createElement('div');
            submittedMsg.textContent = 'Answer already submitted';
            submittedMsg.style.cssText = 'color: #666; font-size: 0.85rem; font-style: italic;';
            contentArea.appendChild(submittedMsg);
        }

        innerContainer.appendChild(contentArea);
        container.appendChild(outerContainer);
    }

    return {
        render: render,
        getDraft: getDraft,
        getDraftComposite: getDraftComposite,
        setDraft: setDraft
    };
})();
