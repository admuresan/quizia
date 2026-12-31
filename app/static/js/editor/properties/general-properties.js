// General properties rendering for properties panel
(function() {
    'use strict';
    
    if (typeof Editor === 'undefined') {
        window.Editor = {};
    }
    if (!Editor.PropertiesPanel) {
        Editor.PropertiesPanel = {};
    }
    
    // Use centralized color picker from Editor.ColorPicker
    if (!Editor.ColorPicker) {
        console.error('Editor.ColorPicker not loaded. Make sure color-picker.js is included before general-properties.js');
    }
    
    // Legacy function for backwards compatibility - redirects to centralized picker
    function openColorPickerModal(currentColor, onColorChange) {
        if (Editor.ColorPicker && Editor.ColorPicker.open) {
            Editor.ColorPicker.open(currentColor, onColorChange);
        }
    }
    
    // Legacy helper functions - redirect to centralized picker
    function parseColorWithOpacity(colorValue) {
        if (Editor.ColorPicker && Editor.ColorPicker.parseColor) {
            return Editor.ColorPicker.parseColor(colorValue);
        }
        return { hex: colorValue || '#000000', opacity: 1 };
    }
    
    function hexToRgba(hex, opacity) {
        if (Editor.ColorPicker && Editor.ColorPicker.hexToRgba) {
            return Editor.ColorPicker.hexToRgba(hex, opacity);
        }
        return hex;
    }
    
    function questionChildLayout(page, element, create) {
        if (!page || !element || !element.parent_id) return null;
        const viewName = element.view || (element.type === 'answer_input' ? 'participant' : 'control');
        const view = page.views && page.views[viewName];
        const configKey = element.type === 'answer_input' ? 'answer_input_config' : 'answer_display_config';
        if (window.QuestionUtils && QuestionUtils.childLayoutConfig) {
            return QuestionUtils.childLayoutConfig(view, element, configKey, !!create);
        }
        if (!view || !view.local_element_configs) return null;
        const local = view.local_element_configs[element.parent_id];
        return local ? local[configKey] : null;
    }

    // Helper function to normalize media URLs - always works, even if Utils isn't loaded
    function normalizeMediaUrlSafe(url) {
        if (!url || typeof url !== 'string') {
            return url || '';
        }
        
        // If already relative, return as-is
        if (url.startsWith('/')) {
            return url;
        }
        
        // Try to use Editor.Utils or window.UrlUtils if available
        if (Editor && Editor.Utils && Editor.Utils.normalizeMediaUrl) {
            return Editor.Utils.normalizeMediaUrl(url);
        }
        if (window.UrlUtils && window.UrlUtils.normalizeMediaUrl) {
            return window.UrlUtils.normalizeMediaUrl(url);
        }
        
        // Fallback: Always convert HTTP URLs pointing to /api/media/serve/ to relative
        // This is critical for IP addresses which can't be upgraded to HTTPS
        if (url.startsWith('http://') && url.includes('/api/media/serve/')) {
            const match = url.match(/\/api\/media\/serve\/.+$/);
            if (match) {
                return match[0];
            }
        }
        
        // If not absolute URL, assume it's a filename
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            return '/api/media/serve/' + url;
        }
        
        // Return as-is if we can't normalize
        return url;
    }
    
    Editor.PropertiesPanel.renderGeneralProperties = function(container, selectedElement) {
        if (!selectedElement) {
            container.innerHTML = '<p>No element selected</p>';
            return;
        }
        
        const self = this;
        const currentQuiz = this.getCurrentQuiz();
        const currentPageIndex = this.getCurrentPageIndex();
        const currentView = this.getCurrentView();
        const page = currentQuiz.pages[currentPageIndex];
        
        // Position - absolute pixel values from top-left corner of canvas (0,0 = top-left)
        const positionGroup = document.createElement('div');
        positionGroup.className = 'property-group';
        const positionLabel = document.createElement('label');
        positionLabel.textContent = 'Position (px from top-left)';
        positionLabel.style.cssText = 'display: block; margin-bottom: 0.5rem; font-size: 0.9rem; font-weight: 500;';
        positionGroup.appendChild(positionLabel);
        
        const positionContainer = document.createElement('div');
        positionContainer.style.cssText = 'display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;';
        
        // For answer_input/answer_display elements, read position from config
        let currentX = selectedElement.x || 0;
        let currentY = selectedElement.y || 0;
        
        if ((selectedElement.type === 'answer_input' || selectedElement.type === 'answer_display') && selectedElement.parent_id) {
            const childLayout = questionChildLayout(page, selectedElement, false);
            if (childLayout) {
                currentX = childLayout.x !== undefined ? childLayout.x : currentX;
                currentY = childLayout.y !== undefined ? childLayout.y : currentY;
            }
        }
        
        const xGroup = document.createElement('div');
        const xLabel = document.createElement('label');
        xLabel.textContent = 'X (left)';
        xLabel.style.cssText = 'display: block; margin-bottom: 0.25rem; font-size: 0.85rem; color: #666;';
        const xInput = document.createElement('input');
        xInput.type = 'number';
        xInput.step = '1';
        xInput.dataset.property = 'x'; // Add data attribute for easy selection
        // Display absolute pixel value from top-left corner (0,0 = top-left)
        xInput.value = Math.round(currentX);
        xInput.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px;';
        xInput.title = 'Absolute pixel position from left edge of canvas (0 = left edge)';
        xInput.onchange = () => {
                const newX = parseFloat(xInput.value) || 0;
                selectedElement.x = newX;
                // Also update the config immediately
                if ((selectedElement.type === 'answer_input' || selectedElement.type === 'answer_display') && selectedElement.parent_id) {
                    const childLayout = questionChildLayout(page, selectedElement, true);
                    if (childLayout) childLayout.x = newX;
                }
                if (self.updateElementConfigInQuiz) {
                    self.updateElementConfigInQuiz(selectedElement);
                }
                self.updateElementDisplay();
                self.autosaveQuiz();
            };
        xGroup.appendChild(xLabel);
        xGroup.appendChild(xInput);
        
        const yGroup = document.createElement('div');
        const yLabel = document.createElement('label');
        yLabel.textContent = 'Y (top)';
        yLabel.style.cssText = 'display: block; margin-bottom: 0.25rem; font-size: 0.85rem; color: #666;';
        const yInput = document.createElement('input');
        yInput.type = 'number';
        yInput.step = '1';
        yInput.dataset.property = 'y'; // Add data attribute for easy selection
        // Display absolute pixel value from top-left corner (0,0 = top-left)
        yInput.value = Math.round(currentY);
        yInput.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px;';
        yInput.title = 'Absolute pixel position from top edge of canvas (0 = top edge)';
        yInput.onchange = () => {
                const newY = parseFloat(yInput.value) || 0;
                selectedElement.y = newY;
                // Also update the config immediately
                if ((selectedElement.type === 'answer_input' || selectedElement.type === 'answer_display') && selectedElement.parent_id) {
                    const childLayout = questionChildLayout(page, selectedElement, true);
                    if (childLayout) childLayout.y = newY;
                }
                if (self.updateElementConfigInQuiz) {
                    self.updateElementConfigInQuiz(selectedElement);
                }
                self.updateElementDisplay();
                self.autosaveQuiz();
            };
        yGroup.appendChild(yLabel);
        yGroup.appendChild(yInput);
        
        positionContainer.appendChild(xGroup);
        positionContainer.appendChild(yGroup);
        positionGroup.appendChild(positionContainer);
        container.appendChild(positionGroup);
        
        // Size
        const sizeGroup = document.createElement('div');
        sizeGroup.className = 'property-group';
        const sizeLabel = document.createElement('label');
        sizeLabel.textContent = 'Size';
        sizeGroup.appendChild(sizeLabel);
        
        const sizeContainer = document.createElement('div');
        sizeContainer.style.cssText = 'display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;';
        
        // For answer_input elements in participant view, read from answer_input_config
        // For answer_display elements in control view, read from answer_display_config
        let currentWidth = selectedElement.width || 100;
        let currentHeight = selectedElement.height || 100;
        
        if ((selectedElement.type === 'answer_input' || selectedElement.type === 'answer_display') && selectedElement.parent_id) {
            const childLayout = questionChildLayout(page, selectedElement, false);
            if (childLayout) {
                currentWidth = childLayout.width !== undefined ? childLayout.width : currentWidth;
                currentHeight = childLayout.height !== undefined ? childLayout.height : currentHeight;
            }
        }
        
        const widthGroup = document.createElement('div');
        const widthLabel = document.createElement('label');
        widthLabel.textContent = 'Width';
        widthLabel.style.cssText = 'display: block; margin-bottom: 0.25rem; font-size: 0.9rem;';
        const widthInput = document.createElement('input');
        widthInput.type = 'number';
        widthInput.dataset.property = 'width'; // Add data attribute for easy selection
        widthInput.value = currentWidth;
        widthInput.min = '1';
        widthInput.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px;';
        widthInput.onchange = () => {
                const newWidth = parseFloat(widthInput.value) || 100;
                selectedElement.width = newWidth;
                // Also update the element object immediately so it reflects the change
                if ((selectedElement.type === 'answer_input' || selectedElement.type === 'answer_display') && selectedElement.parent_id) {
                    const childLayout = questionChildLayout(page, selectedElement, true);
                    if (childLayout) childLayout.width = newWidth;
                }
                if (self.updateElementConfigInQuiz) {
                    self.updateElementConfigInQuiz(selectedElement);
                }
                self.updateElementDisplay();
                self.autosaveQuiz();
            };
        widthGroup.appendChild(widthLabel);
        widthGroup.appendChild(widthInput);
        
        const heightGroup = document.createElement('div');
        const heightLabel = document.createElement('label');
        heightLabel.textContent = 'Height';
        heightLabel.style.cssText = 'display: block; margin-bottom: 0.25rem; font-size: 0.9rem;';
        const heightInput = document.createElement('input');
        heightInput.type = 'number';
        heightInput.dataset.property = 'height'; // Add data attribute for easy selection
        heightInput.value = currentHeight;
        heightInput.min = '1';
        heightInput.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px;';
        heightInput.onchange = () => {
                const newHeight = parseFloat(heightInput.value) || 100;
                selectedElement.height = newHeight;
                // Also update the element object immediately so it reflects the change
                if ((selectedElement.type === 'answer_input' || selectedElement.type === 'answer_display') && selectedElement.parent_id) {
                    const childLayout = questionChildLayout(page, selectedElement, true);
                    if (childLayout) childLayout.height = newHeight;
                }
                if (self.updateElementConfigInQuiz) {
                    self.updateElementConfigInQuiz(selectedElement);
                }
                self.updateElementDisplay();
                self.autosaveQuiz();
            };
        heightGroup.appendChild(heightLabel);
        heightGroup.appendChild(heightInput);
        
        sizeContainer.appendChild(widthGroup);
        sizeContainer.appendChild(heightGroup);
        sizeGroup.appendChild(sizeContainer);
        container.appendChild(sizeGroup);
        
        // Rotation (for shapes and some media)
        if (['rectangle', 'circle', 'triangle', 'arrow', 'line', 'plus', 'image', 'video'].includes(selectedElement.type)) {
            const rotationGroup = document.createElement('div');
            rotationGroup.className = 'property-group';
            const rotationLabel = document.createElement('label');
            rotationLabel.textContent = 'Rotation (degrees)';
            const rotationInput = document.createElement('input');
            rotationInput.type = 'number';
            rotationInput.dataset.property = 'rotation'; // Add data attribute for easy selection
            rotationInput.value = selectedElement.rotation || 0;
            rotationInput.min = '-360';
            rotationInput.max = '360';
            rotationInput.step = '1';
            rotationInput.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px;';
            rotationInput.onchange = () => {
                selectedElement.rotation = parseFloat(rotationInput.value) || 0;
                if (self.updateElementConfigInQuiz) {
                    self.updateElementConfigInQuiz(selectedElement);
                }
                self.updateElementDisplay();
                self.autosaveQuiz();
            };
            rotationGroup.appendChild(rotationLabel);
            rotationGroup.appendChild(rotationInput);
            container.appendChild(rotationGroup);
        }
        
        // Fill and border properties for shapes
        if (['rectangle', 'circle', 'triangle', 'arrow', 'line', 'plus'].includes(selectedElement.type)) {
            // Fill color with opacity
            const fillColorGroup = document.createElement('div');
            fillColorGroup.className = 'property-group';
            const fillColorLabel = document.createElement('label');
            fillColorLabel.textContent = 'Fill Color';
            fillColorLabel.style.cssText = 'display: block; margin-bottom: 0.5rem; font-size: 0.9rem; font-weight: 500;';
            fillColorGroup.appendChild(fillColorLabel);
            
            const fillColorButton = Editor.ColorPicker.createButton(
                selectedElement.fill_color || '#ddd',
                (rgbaColor) => {
                    selectedElement.fill_color = rgbaColor;
                    if (self.updateElementPropertiesInQuiz) {
                        self.updateElementPropertiesInQuiz(selectedElement);
                    }
                    self.updateElementDisplay();
                    self.autosaveQuiz();
                },
                () => self.getCurrentQuiz()
            );
            fillColorGroup.appendChild(fillColorButton);
            container.appendChild(fillColorGroup);
            
            // Border color with opacity
            const borderColorGroup = document.createElement('div');
            borderColorGroup.className = 'property-group';
            const borderColorLabel = document.createElement('label');
            borderColorLabel.textContent = 'Border Color';
            borderColorLabel.style.cssText = 'display: block; margin-bottom: 0.5rem; font-size: 0.9rem; font-weight: 500;';
            borderColorGroup.appendChild(borderColorLabel);
            
            const borderColorButton = Editor.ColorPicker.createButton(
                selectedElement.border_color || '#999',
                (rgbaColor) => {
                    selectedElement.border_color = rgbaColor;
                    if (self.updateElementPropertiesInQuiz) {
                        self.updateElementPropertiesInQuiz(selectedElement);
                    }
                    self.updateElementDisplay();
                    self.autosaveQuiz();
                },
                () => self.getCurrentQuiz()
            );
            borderColorGroup.appendChild(borderColorButton);
            container.appendChild(borderColorGroup);
            
            // Border width
            const borderWidthGroup = document.createElement('div');
            borderWidthGroup.className = 'property-group';
            const borderWidthLabel = document.createElement('label');
            borderWidthLabel.textContent = 'Border Width';
            const borderWidthInput = document.createElement('input');
            borderWidthInput.type = 'number';
            borderWidthInput.value = selectedElement.border_width || 2;
            borderWidthInput.min = '0';
            borderWidthInput.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px;';
            borderWidthInput.onchange = () => {
                selectedElement.border_width = parseInt(borderWidthInput.value) || 0;
                if (self.updateElementPropertiesInQuiz) {
                    self.updateElementPropertiesInQuiz(selectedElement);
                }
                self.updateElementDisplay();
                self.autosaveQuiz();
            };
            borderWidthGroup.appendChild(borderWidthLabel);
            borderWidthGroup.appendChild(borderWidthInput);
            container.appendChild(borderWidthGroup);
        }
        
        // Rich text editor with toolbar - completely rewritten using deltabooks approach
        if (selectedElement.type === 'richtext') {
            const contentGroup = document.createElement('div');
            contentGroup.className = 'property-group';
            const contentLabel = document.createElement('label');
            contentLabel.textContent = 'Content';
            contentLabel.style.marginBottom = '0.5rem';
            contentLabel.style.display = 'block';
            contentGroup.appendChild(contentLabel);
            
            // Contenteditable div for rich text editing - declare early so it can be referenced
            const editor = document.createElement('div');
            editor.contentEditable = true;
            editor.className = 'richtext-editor';
            editor.dataset.elementId = selectedElement.id;
            editor.innerHTML = selectedElement.content || '<p>Enter your text here</p>';
            const backgroundColor = selectedElement.background_color || 'transparent';
            
            // Keep the editor at a readable size. Font size stays in the HTML for the canvas object.
            editor.style.cssText = 'border: 1px solid #ddd; border-top: none; border-radius: 0 0 4px 4px; min-height: 220px; max-height: 360px; padding: 15px; background: ' + backgroundColor + '; font-family: inherit; font-size: 16px; line-height: 1.45; overflow-y: auto; display: flex; flex-direction: column;';
            
            // Initialize vertical alignment from element properties
            const vAlign = selectedElement.text_align_vertical || 'top';
            if (vAlign === 'middle') {
                editor.style.justifyContent = 'center';
            } else if (vAlign === 'bottom') {
                editor.style.justifyContent = 'flex-end';
            } else {
                editor.style.justifyContent = 'flex-start'; // top or default
            }
            
            // Initialize horizontal alignment from element properties
            const hAlign = selectedElement.text_align_horizontal || 'left';
            if (hAlign === 'center') {
                editor.style.alignItems = 'center';
            } else if (hAlign === 'right') {
                editor.style.alignItems = 'flex-end';
            } else {
                editor.style.alignItems = 'flex-start'; // left or default
            }
            
            // Mark editor as interacting to prevent panel re-renders while typing
            editor.dataset.interacting = 'false';
            
            // Simple save function - just save the HTML content (declared early so it can be referenced)
            let bgColorInput = null; // Will be set later
            let currentBackgroundColor = selectedElement.background_color || null; // Track current background color
            let richTextSaveTimer = null;
            const syncRichTextLive = () => {
                selectedElement.content = editor.innerHTML;
                if (currentBackgroundColor !== null) {
                    selectedElement.background_color = currentBackgroundColor;
                }
                if (editor.style.justifyContent === 'center') {
                    selectedElement.text_align_vertical = 'middle';
                } else if (editor.style.justifyContent === 'flex-end') {
                    selectedElement.text_align_vertical = 'bottom';
                } else if (editor.style.justifyContent) {
                    selectedElement.text_align_vertical = 'top';
                }
                if (editor.style.alignItems === 'center') {
                    selectedElement.text_align_horizontal = 'center';
                } else if (editor.style.alignItems === 'flex-end') {
                    selectedElement.text_align_horizontal = 'right';
                } else if (editor.style.alignItems) {
                    selectedElement.text_align_horizontal = 'left';
                }
                if (self.updateElementPropertiesInQuiz) {
                    self.updateElementPropertiesInQuiz(selectedElement);
                }
                if (self.updateElementDisplay) {
                    self.updateElementDisplay(selectedElement);
                }
                if (richTextSaveTimer) {
                    clearTimeout(richTextSaveTimer);
                }
                richTextSaveTimer = setTimeout(() => {
                    if (self.autosaveQuiz) {
                        self.autosaveQuiz();
                    }
                }, 400);
            };
            
            const formatText = (command, value = null) => {
                editor.focus();
                document.execCommand(command, false, value);
                if (typeof updateToolbarFromContent === 'function') {
                    setTimeout(updateToolbarFromContent, 0);
                }
                syncRichTextLive();
            };

            let savedEditorRange = null;
            const rangeIsInEditor = (range) => {
                if (!range) return false;
                const node = range.commonAncestorContainer;
                return node === editor || editor.contains(node);
            };
            const saveEditorSelection = () => {
                const selection = window.getSelection();
                if (!selection.rangeCount) return;
                const range = selection.getRangeAt(0);
                if (rangeIsInEditor(range)) {
                    savedEditorRange = range.cloneRange();
                }
            };
            const restoreEditorSelection = () => {
                if (!savedEditorRange) return false;
                try {
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(savedEditorRange);
                    return true;
                } catch (e) {
                    savedEditorRange = null;
                    return false;
                }
            };
            const getEditorRange = () => {
                const selection = window.getSelection();
                if (selection.rangeCount > 0) {
                    const range = selection.getRangeAt(0);
                    if (rangeIsInEditor(range)) return range;
                }
                if (savedEditorRange && rangeIsInEditor(savedEditorRange)) {
                    restoreEditorSelection();
                    return savedEditorRange;
                }
                return null;
            };
            const placeCaretInside = (node) => {
                const selection = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(node);
                range.collapse(false);
                selection.removeAllRanges();
                selection.addRange(range);
            };
            const editorIsEmpty = () => ((editor.textContent || '').replace(/\u00a0/g, ' ').trim().length === 0);
            const defaultStyleKey = (styleProp) => 'default' + styleProp.charAt(0).toUpperCase() + styleProp.slice(1);
            const applyDefaultStylesToNode = (node) => {
                if (editor.dataset.defaultColor) node.style.color = editor.dataset.defaultColor;
                if (editor.dataset.defaultFontSize) node.style.fontSize = editor.dataset.defaultFontSize;
                if (editor.dataset.defaultFontFamily) node.style.fontFamily = editor.dataset.defaultFontFamily;
            };
            const seedEmptyEditorDefaults = () => {
                editor.innerHTML = '';
                const span = document.createElement('span');
                applyDefaultStylesToNode(span);
                span.appendChild(document.createElement('br'));
                editor.appendChild(span);
                placeCaretInside(span);
            };
            const applyStyleToAllContent = (styleProp, value) => {
                editor.dataset[defaultStyleKey(styleProp)] = value;
                editor.style[styleProp] = value;
                editor.querySelectorAll('*').forEach((node) => {
                    node.style[styleProp] = value;
                });
                if (editorIsEmpty()) {
                    seedEmptyEditorDefaults();
                    return;
                }
                const wrapper = document.createElement('span');
                wrapper.style[styleProp] = value;
                applyDefaultStylesToNode(wrapper);
                while (editor.firstChild) {
                    wrapper.appendChild(editor.firstChild);
                }
                editor.appendChild(wrapper);
                placeCaretInside(wrapper);
            };
            const wrapRangeWithStyle = (range, styleProp, value) => {
                const span = document.createElement('span');
                span.style[styleProp] = value;
                try {
                    range.surroundContents(span);
                } catch (e) {
                    const contents = range.extractContents();
                    span.appendChild(contents);
                    range.insertNode(span);
                }
                span.querySelectorAll('*').forEach((node) => {
                    node.style[styleProp] = value;
                });
                const selection = window.getSelection();
                const after = document.createRange();
                after.setStartAfter(span);
                after.collapse(true);
                selection.removeAllRanges();
                selection.addRange(after);
            };
            const applyRichTextStyle = (styleProp, value) => {
                editor.focus();
                restoreEditorSelection();
                const range = getEditorRange();
                if (range && !range.collapsed && rangeIsInEditor(range)) {
                    wrapRangeWithStyle(range, styleProp, value);
                } else {
                    applyStyleToAllContent(styleProp, value);
                }
                savedEditorRange = null;
                if (typeof updateToolbarFromContent === 'function') {
                    setTimeout(updateToolbarFromContent, 0);
                }
                syncRichTextLive();
            };
            
            // Toolbar container with two rows
            const toolbarContainer = document.createElement('div');
            toolbarContainer.style.cssText = 'border: 1px solid #ddd; border-bottom: none; border-radius: 4px 4px 0 0; background: #f5f5f5;';
            
            // First row - main formatting controls
            const toolbar = document.createElement('div');
            toolbar.style.cssText = 'padding: 4px; display: flex; gap: 3px; align-items: center; flex-wrap: nowrap;';
            
            // Bold button
            const boldBtn = document.createElement('button');
            boldBtn.innerHTML = '<strong>B</strong>';
            boldBtn.title = 'Bold';
            boldBtn.type = 'button';
            boldBtn.style.cssText = 'padding: 4px 8px; border: 1px solid #dee2e6; background: white; cursor: pointer; border-radius: 3px; font-size: 12px; font-weight: 500; min-width: 28px;';
            boldBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                formatText('bold');
            };
            toolbar.appendChild(boldBtn);
            
            // Italic button
            const italicBtn = document.createElement('button');
            italicBtn.innerHTML = '<em>I</em>';
            italicBtn.title = 'Italic';
            italicBtn.type = 'button';
            italicBtn.style.cssText = 'padding: 4px 8px; border: 1px solid #dee2e6; background: white; cursor: pointer; border-radius: 3px; font-size: 12px; font-style: italic; min-width: 28px;';
            italicBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                formatText('italic');
            };
            toolbar.appendChild(italicBtn);
            
            // Underline button
            const underlineBtn = document.createElement('button');
            underlineBtn.innerHTML = '<u>U</u>';
            underlineBtn.title = 'Underline';
            underlineBtn.type = 'button';
            underlineBtn.style.cssText = 'padding: 4px 8px; border: 1px solid #dee2e6; background: white; cursor: pointer; border-radius: 3px; font-size: 12px; text-decoration: underline; min-width: 28px;';
            underlineBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                formatText('underline');
            };
            toolbar.appendChild(underlineBtn);
            
            // Strikethrough button
            const strikethroughBtn = document.createElement('button');
            strikethroughBtn.innerHTML = '<s>S</s>';
            strikethroughBtn.title = 'Strikethrough';
            strikethroughBtn.type = 'button';
            strikethroughBtn.style.cssText = 'padding: 4px 8px; border: 1px solid #dee2e6; background: white; cursor: pointer; border-radius: 3px; font-size: 12px; text-decoration: line-through; min-width: 28px;';
            strikethroughBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                formatText('strikeThrough');
            };
            toolbar.appendChild(strikethroughBtn);
            
            // Separator
            const separator1 = document.createElement('div');
            separator1.style.cssText = 'width: 1px; height: 20px; background: #dee2e6; margin: 0 2px;';
            toolbar.appendChild(separator1);
            
            // Text color picker button that opens modal
            const colorInput = document.createElement('button');
            const parsedTextColor = Editor.ColorPicker ? Editor.ColorPicker.parseColor(editor.style.color || '#000000') : { hex: '#000000', opacity: 1 };
            colorInput.title = 'Text Color';
            colorInput.style.cssText = 'width: 28px; height: 24px; border: 1px solid #dee2e6; border-radius: 3px; cursor: pointer; padding: 0; background: ' + (parsedTextColor.opacity < 1 && Editor.ColorPicker ? Editor.ColorPicker.hexToRgba(parsedTextColor.hex, parsedTextColor.opacity) : parsedTextColor.hex) + '; position: relative;';
            
            colorInput.onmousedown = (e) => {
                e.stopPropagation();
                e.preventDefault();
                saveEditorSelection();
                
                const currentColor = editor.dataset.defaultColor || editor.style.color || '#000000';
                if (Editor.ColorPicker && Editor.ColorPicker.open) {
                    Editor.ColorPicker.open(currentColor, (rgbaColor) => {
                    applyRichTextStyle('color', rgbaColor);
                    const newParsed = Editor.ColorPicker ? Editor.ColorPicker.parseColor(rgbaColor) : { hex: rgbaColor, opacity: 1 };
                    colorInput.style.background = newParsed.opacity < 1 && Editor.ColorPicker ? Editor.ColorPicker.hexToRgba(newParsed.hex, newParsed.opacity) : newParsed.hex;
                    }, () => self.getCurrentQuiz());
                }
            };
            
            toolbar.appendChild(colorInput);
            
            // Background color picker button that opens modal
            bgColorInput = document.createElement('button');
            const parsedBgColor = Editor.ColorPicker ? Editor.ColorPicker.parseColor(selectedElement.background_color || editor.style.backgroundColor || '#ffffff') : { hex: '#ffffff', opacity: 1 };
            bgColorInput.title = 'Background Color';
            bgColorInput.style.cssText = 'width: 28px; height: 24px; border: 1px solid #dee2e6; border-radius: 3px; cursor: pointer; padding: 0; background: ' + (parsedBgColor.opacity < 1 && Editor.ColorPicker ? Editor.ColorPicker.hexToRgba(parsedBgColor.hex, parsedBgColor.opacity) : parsedBgColor.hex) + '; position: relative;';
            
            bgColorInput.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                const currentBgColor = editor.style.backgroundColor || selectedElement.background_color || '#ffffff';
                if (Editor.ColorPicker && Editor.ColorPicker.open) {
                    Editor.ColorPicker.open(currentBgColor, (rgbaColor) => {
                        editor.style.backgroundColor = rgbaColor;
                        // Save the selected color to the tracked variable
                        currentBackgroundColor = rgbaColor;
                        // Update button appearance
                        const newParsed = Editor.ColorPicker ? Editor.ColorPicker.parseColor(rgbaColor) : { hex: rgbaColor, opacity: 1 };
                        bgColorInput.style.background = newParsed.opacity < 1 && Editor.ColorPicker ? Editor.ColorPicker.hexToRgba(newParsed.hex, newParsed.opacity) : newParsed.hex;
                        syncRichTextLive();
                    }, () => self.getCurrentQuiz());
                }
            };
            
            toolbar.appendChild(bgColorInput);
            
            // Separator
            const separator3 = document.createElement('div');
            separator3.style.cssText = 'width: 1px; height: 20px; background: #dee2e6; margin: 0 2px;';
            toolbar.appendChild(separator3);
            
            // Alignment dropdown button with menu
            const alignContainer = document.createElement('div');
            alignContainer.style.cssText = 'position: relative; display: inline-block;';
            
            const alignBtn = document.createElement('button');
            alignBtn.innerHTML = '⬌ ⬍';
            alignBtn.title = 'Alignment';
            alignBtn.type = 'button';
            alignBtn.style.cssText = 'padding: 4px 8px; border: 1px solid #dee2e6; background: white; cursor: pointer; border-radius: 3px; font-size: 12px; min-width: 28px;';
            
            const alignDropdown = document.createElement('div');
            alignDropdown.style.cssText = 'display: none; position: absolute; top: 100%; left: 0; background: white; border: 1px solid #dee2e6; border-radius: 3px; box-shadow: 0 2px 8px rgba(0,0,0,0.15); z-index: 1000; margin-top: 2px; min-width: 120px;';
            
            // Horizontal alignment options
            const hAlignLabel = document.createElement('div');
            hAlignLabel.textContent = 'Horizontal:';
            hAlignLabel.style.cssText = 'padding: 4px 8px; font-size: 11px; font-weight: bold; color: #666; border-bottom: 1px solid #eee;';
            alignDropdown.appendChild(hAlignLabel);
            
            const alignLeftOption = document.createElement('div');
            alignLeftOption.innerHTML = '⬅ Left';
            alignLeftOption.style.cssText = 'padding: 6px 8px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 6px;';
            alignLeftOption.onmouseover = () => alignLeftOption.style.background = '#f0f0f0';
            alignLeftOption.onmouseout = () => alignLeftOption.style.background = 'white';
            alignLeftOption.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                formatText('justifyLeft');
                editor.style.alignItems = 'flex-start';
                selectedElement.text_align_horizontal = 'left';
                syncRichTextLive();
                alignDropdown.style.display = 'none';
            };
            alignDropdown.appendChild(alignLeftOption);
            
            const alignCenterOption = document.createElement('div');
            alignCenterOption.innerHTML = '⬌ Center';
            alignCenterOption.style.cssText = 'padding: 6px 8px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 6px;';
            alignCenterOption.onmouseover = () => alignCenterOption.style.background = '#f0f0f0';
            alignCenterOption.onmouseout = () => alignCenterOption.style.background = 'white';
            alignCenterOption.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                formatText('justifyCenter');
                editor.style.alignItems = 'center';
                selectedElement.text_align_horizontal = 'center';
                syncRichTextLive();
                alignDropdown.style.display = 'none';
            };
            alignDropdown.appendChild(alignCenterOption);
            
            const alignRightOption = document.createElement('div');
            alignRightOption.innerHTML = '➡ Right';
            alignRightOption.style.cssText = 'padding: 6px 8px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 6px;';
            alignRightOption.onmouseover = () => alignRightOption.style.background = '#f0f0f0';
            alignRightOption.onmouseout = () => alignRightOption.style.background = 'white';
            alignRightOption.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                formatText('justifyRight');
                editor.style.alignItems = 'flex-end';
                selectedElement.text_align_horizontal = 'right';
                syncRichTextLive();
                alignDropdown.style.display = 'none';
            };
            alignDropdown.appendChild(alignRightOption);
            
            // Vertical alignment options
            const vAlignLabel = document.createElement('div');
            vAlignLabel.textContent = 'Vertical:';
            vAlignLabel.style.cssText = 'padding: 4px 8px; font-size: 11px; font-weight: bold; color: #666; border-top: 1px solid #eee; border-bottom: 1px solid #eee; margin-top: 2px;';
            alignDropdown.appendChild(vAlignLabel);
            
            const alignTopOption = document.createElement('div');
            alignTopOption.innerHTML = '▲ Top';
            alignTopOption.style.cssText = 'padding: 6px 8px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 6px;';
            alignTopOption.onmouseover = () => alignTopOption.style.background = '#f0f0f0';
            alignTopOption.onmouseout = () => alignTopOption.style.background = 'white';
            alignTopOption.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                editor.style.justifyContent = 'flex-start';
                selectedElement.text_align_vertical = 'top';
                syncRichTextLive();
                alignDropdown.style.display = 'none';
            };
            alignDropdown.appendChild(alignTopOption);
            
            const alignMiddleOption = document.createElement('div');
            alignMiddleOption.innerHTML = '⬌ Middle';
            alignMiddleOption.style.cssText = 'padding: 6px 8px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 6px;';
            alignMiddleOption.onmouseover = () => alignMiddleOption.style.background = '#f0f0f0';
            alignMiddleOption.onmouseout = () => alignMiddleOption.style.background = 'white';
            alignMiddleOption.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                editor.style.justifyContent = 'center';
                selectedElement.text_align_vertical = 'middle';
                syncRichTextLive();
                alignDropdown.style.display = 'none';
            };
            alignDropdown.appendChild(alignMiddleOption);
            
            const alignBottomOption = document.createElement('div');
            alignBottomOption.innerHTML = '▼ Bottom';
            alignBottomOption.style.cssText = 'padding: 6px 8px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 6px;';
            alignBottomOption.onmouseover = () => alignBottomOption.style.background = '#f0f0f0';
            alignBottomOption.onmouseout = () => alignBottomOption.style.background = 'white';
            alignBottomOption.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                editor.style.justifyContent = 'flex-end';
                selectedElement.text_align_vertical = 'bottom';
                syncRichTextLive();
                alignDropdown.style.display = 'none';
            };
            alignDropdown.appendChild(alignBottomOption);
            
            alignBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                // Toggle dropdown
                const isVisible = alignDropdown.style.display === 'block';
                alignDropdown.style.display = isVisible ? 'none' : 'block';
            };
            
            // Close dropdown when clicking outside
            document.addEventListener('click', (e) => {
                if (!alignContainer.contains(e.target)) {
                    alignDropdown.style.display = 'none';
                }
            });
            
            alignContainer.appendChild(alignBtn);
            alignContainer.appendChild(alignDropdown);
            toolbar.appendChild(alignContainer);
            
            toolbarContainer.appendChild(toolbar);
            
            // Second row - font size and font family dropdowns
            const toolbarRow2 = document.createElement('div');
            toolbarRow2.style.cssText = 'padding: 4px; border-top: 1px solid #ddd; display: flex; gap: 6px; align-items: center;';
            
            // Font size dropdown
            const fontSizeLabel = document.createElement('label');
            fontSizeLabel.textContent = 'Size:';
            fontSizeLabel.style.cssText = 'font-size: 12px; margin-right: 4px; flex-shrink: 0;';
            toolbarRow2.appendChild(fontSizeLabel);
            
            const fontSizeContainer = document.createElement('div');
            fontSizeContainer.style.cssText = 'flex: 0 0 auto; min-width: 0;';
            const fontSizeSelect = document.createElement('select');
            fontSizeSelect.style.cssText = 'padding: 4px 6px; border: 1px solid #dee2e6; background: white; cursor: pointer; border-radius: 3px; font-size: 12px; min-width: 50px; max-width: 60px; width: 60px; box-sizing: border-box;';
            fontSizeSelect.dataset.interacting = 'false';
            
            // Font sizes - execCommand fontSize values map to: 1=10px, 2=13px, 3=16px, 4=18px, 5=24px, 6=32px, 7=48px
            // We'll use pixel values directly by applying inline styles
            const fontSizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72];
            fontSizes.forEach(size => {
                const option = document.createElement('option');
                option.value = size;
                option.textContent = size;
                fontSizeSelect.appendChild(option);
            });
            
            // Set default to 16 if no selection
            fontSizeSelect.value = '16';
            
            fontSizeSelect.addEventListener('mousedown', () => {
                fontSizeSelect.dataset.interacting = 'true';
                saveEditorSelection();
            });
            fontSizeSelect.addEventListener('blur', () => {
                fontSizeSelect.dataset.interacting = 'false';
            });
            fontSizeSelect.onchange = () => {
                fontSizeSelect.dataset.interacting = 'true';
                applyRichTextStyle('fontSize', fontSizeSelect.value + 'px');
                fontSizeSelect.dataset.interacting = 'false';
            };
            
            fontSizeContainer.appendChild(fontSizeSelect);
            toolbarRow2.appendChild(fontSizeContainer);
            
            // Font family dropdown
            const fontLabel = document.createElement('label');
            fontLabel.textContent = 'Font:';
            fontLabel.style.cssText = 'font-size: 12px; margin-right: 4px; margin-left: 8px; flex-shrink: 0;';
            toolbarRow2.appendChild(fontLabel);
            
            const fontFamilyContainer = document.createElement('div');
            fontFamilyContainer.style.cssText = 'flex: 1 1 auto; min-width: 0; max-width: 200px;';
            const fontFamilySelect = document.createElement('select');
            fontFamilySelect.style.cssText = 'padding: 4px 6px; border: 1px solid #dee2e6; background: white; cursor: pointer; border-radius: 3px; font-size: 12px; width: 100%; max-width: 100%; box-sizing: border-box; overflow: hidden; text-overflow: ellipsis;';
            fontFamilySelect.dataset.interacting = 'false';
            
            const fonts = [
                { value: 'Arial', label: 'Arial' },
                { value: 'Times New Roman', label: 'Times New Roman' },
                { value: 'Courier New', label: 'Courier New' },
                { value: 'Georgia', label: 'Georgia' },
                { value: 'Verdana', label: 'Verdana' },
                { value: 'Helvetica', label: 'Helvetica' },
                { value: 'Comic Sans MS', label: 'Comic Sans MS' },
                { value: 'Trebuchet MS', label: 'Trebuchet MS' },
                { value: 'Impact', label: 'Impact' },
                { value: 'Lucida Console', label: 'Lucida Console' },
                { value: 'Tahoma', label: 'Tahoma' },
                { value: 'Palatino', label: 'Palatino' },
                { value: 'Garamond', label: 'Garamond' },
                { value: 'Bookman', label: 'Bookman' },
                { value: 'Century Gothic', label: 'Century Gothic' },
                { value: 'Lucida Sans Unicode', label: 'Lucida Sans Unicode' }
            ];
            
            fonts.forEach(font => {
                const option = document.createElement('option');
                option.value = font.value;
                option.textContent = font.label;
                option.style.fontFamily = font.value;
                fontFamilySelect.appendChild(option);
            });
            
            fontFamilySelect.addEventListener('mousedown', () => {
                fontFamilySelect.dataset.interacting = 'true';
                saveEditorSelection();
            });
            fontFamilySelect.addEventListener('blur', () => {
                fontFamilySelect.dataset.interacting = 'false';
            });
            fontFamilySelect.onchange = () => {
                fontFamilySelect.dataset.interacting = 'true';
                applyRichTextStyle('fontFamily', fontFamilySelect.value);
                fontFamilySelect.dataset.interacting = 'false';
            };
            
            fontFamilyContainer.appendChild(fontFamilySelect);
            toolbarRow2.appendChild(fontFamilyContainer);
            toolbarContainer.appendChild(toolbarRow2);
            
            contentGroup.appendChild(toolbarContainer);
            
            // Function to extract formatting from content and update toolbar
            const updateToolbarFromContent = () => {
                if (!editor || !editor.innerHTML) return;
                
                const content = editor.innerHTML;
                
                // Extract font size from HTML (look for font-size in style attributes)
                const fontSizeMatches = content.match(/font-size:\s*(\d+)px/gi);
                if (fontSizeMatches && fontSizeMatches.length > 0) {
                    // Get the most recent/last font size found
                    const lastMatch = fontSizeMatches[fontSizeMatches.length - 1];
                    const size = parseInt(lastMatch.match(/\d+/)[0]);
                    if (fontSizes && fontSizes.includes(size) && fontSizeSelect) {
                        fontSizeSelect.value = size.toString();
                    }
                } else if (fontSizeSelect) {
                    fontSizeSelect.value = '16';
                }
                
                // Extract font family from HTML
                const fontFamilyMatches = content.match(/font-family:\s*['"]?([^'";}]+)['"]?/gi);
                if (fontFamilyMatches && fontFamilyMatches.length > 0) {
                    const lastMatch = fontFamilyMatches[fontFamilyMatches.length - 1];
                    const familyMatch = lastMatch.match(/font-family:\s*['"]?([^'";}]+)['"]?/i);
                    if (familyMatch && fontFamilySelect) {
                        const family = familyMatch[1].trim();
                        const fontOption = Array.from(fontFamilySelect.options).find(opt => opt.value === family);
                        if (fontOption) {
                            fontFamilySelect.value = family;
                        }
                    }
                } else {
                    // Try to get from computed style
                    try {
                        const firstChild = editor.firstElementChild || editor;
                        if (firstChild && fontFamilySelect) {
                            const computedFamily = window.getComputedStyle(firstChild).fontFamily;
                            const family = computedFamily.split(',')[0].replace(/['"]/g, '').trim();
                            const fontOption = Array.from(fontFamilySelect.options).find(opt => opt.value === family);
                            if (fontOption) {
                                fontFamilySelect.value = family;
                            }
                        }
                    } catch (e) {
                        // Ignore errors
                    }
                }
                
                // Extract text color from HTML
                const colorMatches = content.match(/color:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|rgb\([^)]+\))/gi);
                if (colorMatches && colorMatches.length > 0 && colorInput) {
                    const lastMatch = colorMatches[colorMatches.length - 1];
                    const colorMatch = lastMatch.match(/color:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|rgb\([^)]+\))/i);
                    if (colorMatch) {
                        let color = colorMatch[1];
                        // Convert rgb to hex if needed
                        if (color.startsWith('rgb')) {
                            const rgbMatch = color.match(/\d+/g);
                            if (rgbMatch && rgbMatch.length >= 3) {
                                const r = parseInt(rgbMatch[0]).toString(16).padStart(2, '0');
                                const g = parseInt(rgbMatch[1]).toString(16).padStart(2, '0');
                                const b = parseInt(rgbMatch[2]).toString(16).padStart(2, '0');
                                color = `#${r}${g}${b}`;
                            }
                        }
                        colorInput.value = color;
                    }
                } else {
                    // Try to get from computed style
                    try {
                        const firstChild = editor.firstElementChild || editor;
                        if (firstChild && colorInput) {
                            const computedColor = window.getComputedStyle(firstChild).color;
                            const rgbMatch = computedColor.match(/\d+/g);
                            if (rgbMatch && rgbMatch.length >= 3) {
                                const r = parseInt(rgbMatch[0]).toString(16).padStart(2, '0');
                                const g = parseInt(rgbMatch[1]).toString(16).padStart(2, '0');
                                const b = parseInt(rgbMatch[2]).toString(16).padStart(2, '0');
                                colorInput.value = `#${r}${g}${b}`;
                            }
                        }
                    } catch (e) {
                        // Ignore errors
                    }
                }
                
                // Check for bold, italic, underline, strikethrough in HTML
                const hasBold = content.includes('<strong>') || content.includes('<b>') || 
                               (content.includes('font-weight') && content.match(/font-weight:\s*(bold|700|800|900)/i));
                const hasItalic = content.includes('<em>') || content.includes('<i>') || 
                                 content.includes('font-style:\s*italic');
                const hasUnderline = content.includes('<u>') || 
                                    (content.includes('text-decoration') && content.includes('underline'));
                const hasStrikethrough = content.includes('<s>') || content.includes('<strike>') || content.includes('<del>') ||
                                        (content.includes('text-decoration') && content.includes('line-through'));
                
                // Update button states
                if (boldBtn) {
                    if (hasBold) {
                        boldBtn.style.background = '#2196F3';
                        boldBtn.style.color = 'white';
                    } else {
                        boldBtn.style.background = 'white';
                        boldBtn.style.color = '#333';
                    }
                }
                
                if (italicBtn) {
                    if (hasItalic) {
                        italicBtn.style.background = '#2196F3';
                        italicBtn.style.color = 'white';
                    } else {
                        italicBtn.style.background = 'white';
                        italicBtn.style.color = '#333';
                    }
                }
                
                if (underlineBtn) {
                    if (hasUnderline) {
                        underlineBtn.style.background = '#2196F3';
                        underlineBtn.style.color = 'white';
                    } else {
                        underlineBtn.style.background = 'white';
                        underlineBtn.style.color = '#333';
                    }
                }
                
                if (strikethroughBtn) {
                    if (hasStrikethrough) {
                        strikethroughBtn.style.background = '#2196F3';
                        strikethroughBtn.style.color = 'white';
                    } else {
                        strikethroughBtn.style.background = 'white';
                        strikethroughBtn.style.color = '#333';
                    }
                }
            };
            
            // Update toolbar when selection changes
            editor.addEventListener('mouseup', () => {
                saveEditorSelection();
                setTimeout(updateToolbarFromContent, 0);
            });
            editor.addEventListener('keyup', () => {
                saveEditorSelection();
                setTimeout(updateToolbarFromContent, 0);
            });
            
            // Initial update after editor is added to DOM
            setTimeout(() => {
                updateToolbarFromContent();
            }, 0);
            
            // Editor event listeners
            editor.addEventListener('focus', () => {
                editor.dataset.interacting = 'true';
            });
            editor.addEventListener('blur', () => {
                syncRichTextLive();
                editor.dataset.interacting = 'false';
            });
            editor.addEventListener('input', () => {
                editor.dataset.interacting = 'true';
                const hasDefaults = editor.dataset.defaultColor || editor.dataset.defaultFontSize || editor.dataset.defaultFontFamily;
                if (hasDefaults && editorIsEmpty()) {
                    seedEmptyEditorDefaults();
                } else if (hasDefaults && !editor.querySelector('[style]')) {
                    const wrapper = document.createElement('span');
                    applyDefaultStylesToNode(wrapper);
                    while (editor.firstChild) {
                        wrapper.appendChild(editor.firstChild);
                    }
                    editor.appendChild(wrapper);
                    placeCaretInside(wrapper);
                }
                saveEditorSelection();
                syncRichTextLive();
            });
            
            toolbarContainer.addEventListener('mousedown', (e) => {
                if (e.target.closest('select')) return;
                e.preventDefault();
            });
            
            // Keyboard shortcuts
            editor.addEventListener('keydown', (e) => {
                if (e.ctrlKey || e.metaKey) {
                    if (e.key === 'b') {
                        e.preventDefault();
                        formatText('bold');
                    } else if (e.key === 'i') {
                        e.preventDefault();
                        formatText('italic');
                    } else if (e.key === 'u') {
                        e.preventDefault();
                        formatText('underline');
                    }
                }
            });
            
            contentGroup.appendChild(editor);
            
            container.appendChild(contentGroup);
        }
        
        // Question checkbox - only appears for display view elements (not child elements)
        if ((selectedElement.view === 'display' || !selectedElement.view)) {
            const questionGroup = document.createElement('div');
            questionGroup.className = 'property-group';
            questionGroup.style.marginTop = '4px';
            questionGroup.style.paddingTop = '4px';
            questionGroup.style.borderTop = '1px solid #eee';
            questionGroup.style.marginBottom = '4px';
            questionGroup.style.paddingBottom = '4px';
            questionGroup.style.paddingLeft = '0';
            questionGroup.style.marginLeft = '0';
            const questionLabel = document.createElement('div');
            questionLabel.style.display = 'flex';
            questionLabel.style.alignItems = 'center';
            questionLabel.style.gap = '0.25rem';
            questionLabel.style.fontWeight = '500';
            questionLabel.style.whiteSpace = 'nowrap';
            questionLabel.style.justifyContent = 'flex-start';
            questionLabel.style.margin = '0';
            questionLabel.style.marginBottom = '0';
            questionLabel.style.padding = '0';
            questionLabel.style.textAlign = 'left';
            const questionCheckbox = document.createElement('input');
            questionCheckbox.type = 'checkbox';
            questionCheckbox.checked = selectedElement.is_question || false;
            questionCheckbox.style.margin = '0';
            questionCheckbox.style.marginRight = '0.25rem';
            questionCheckbox.style.cursor = 'pointer';
            questionCheckbox.style.width = 'auto';
            questionCheckbox.style.padding = '0';
            questionCheckbox.style.border = 'none';
            questionCheckbox.style.borderRadius = '0';
            questionCheckbox.onchange = () => {
                const wasQuestion = selectedElement.is_question;
                selectedElement.is_question = questionCheckbox.checked;
                
                // Get current page reference
                const currentQuiz = self.getCurrentQuiz();
                const currentPageIndex = self.getCurrentPageIndex();
                let currentPage = currentQuiz.pages[currentPageIndex];
                if (!currentPage || !Editor.QuizStructure || !Editor.QuizStructure.elementBelongsToPage ||
                    !Editor.QuizStructure.elementBelongsToPage(currentPage, selectedElement)) {
                    return;
                }
                
                if (!selectedElement.is_question) {
                    // Remove child element configs from parent element's view configs (not separate entries)
                    if (currentPage.views) {
                        // Remove answer_input_config from participant view
                        if (currentPage.views.participant && 
                            currentPage.views.participant.local_element_configs && 
                            currentPage.views.participant.local_element_configs[selectedElement.id]) {
                            delete currentPage.views.participant.local_element_configs[selectedElement.id].answer_input_config;
                        }
                        // Remove answer_display_config from control view
                        if (currentPage.views.control && 
                            currentPage.views.control.local_element_configs && 
                            currentPage.views.control.local_element_configs[selectedElement.id]) {
                            delete currentPage.views.control.local_element_configs[selectedElement.id].answer_display_config;
                        }
                        ['participant', 'control'].forEach(function (viewName) {
                            const local = currentPage.views[viewName] &&
                                currentPage.views[viewName].local_element_configs &&
                                currentPage.views[viewName].local_element_configs[selectedElement.id];
                            if (local && local.question_child_configs) {
                                delete local.question_child_configs;
                            }
                        });
                    }
                    // Remove question_config if it exists
                    if (selectedElement.question_config) {
                        delete selectedElement.question_config;
                    }
                    delete selectedElement.questions;
                    delete selectedElement.answer_type;
                    delete selectedElement.options;
                    if (self.activeTab === 'question') {
                        self.activeTab = 'general';
                    }
                } else {
                    // Create child answer elements
                    if (!selectedElement.question_config) {
                        selectedElement.question_config = {};
                    }
                    if (!selectedElement.question_config.question_type) {
                        selectedElement.question_config.question_type = 'text';
                    }
                    if (window.QuestionUtils) {
                        QuestionUtils.ensureQuestions(selectedElement);
                    }
                    
                    if (!wasQuestion) {
                        // Store child element positions in parent element's view configs (not separate entries)
                        const childElements = Editor.ElementCreator.createQuestionChildElements(selectedElement, currentPage);
                        
                        // Find answer_input and answer_display child elements
                        const answerInput = childElements.find(el => el.type === 'answer_input');
                        const answerDisplay = childElements.find(el => el.type === 'answer_display');
                        
                        // Store answer_input position in participant view config
                        if (answerInput) {
                            if (!currentPage.views) {
                                currentPage.views = {
                                    display: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                                    participant: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                                    control: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} }
                                };
                            }
                            if (!currentPage.views.participant.local_element_configs[selectedElement.id]) {
                                currentPage.views.participant.local_element_configs[selectedElement.id] = { config: {} };
                            }
                            
                            // Get default dimensions based on question type
                            const questionType = (selectedElement.question_config && selectedElement.question_config.question_type) || selectedElement.answer_type || 'text';
                            function getDefaultAnswerInputDimensions(answerType) {
                                if (answerType === 'stopwatch') {
                                    return { width: 370, height: 120 };
                                }
                                if (answerType === 'draw') {
                                    return { width: 380, height: 280 };
                                }
                                // Default for other types
                                return { width: 380, height: 175 };
                            }
                            const defaultDims = getDefaultAnswerInputDimensions(questionType);
                            
                            currentPage.views.participant.local_element_configs[selectedElement.id].answer_input_config = {
                                x: answerInput.x !== undefined && answerInput.x !== null ? answerInput.x : 5,
                                y: answerInput.y !== undefined && answerInput.y !== null ? answerInput.y : 0,
                                width: answerInput.width !== undefined && answerInput.width !== null ? answerInput.width : defaultDims.width,
                                height: answerInput.height !== undefined && answerInput.height !== null ? answerInput.height : defaultDims.height,
                                rotation: answerInput.rotation !== undefined && answerInput.rotation !== null ? answerInput.rotation : 0
                            };
                        }
                        
                        // Store answer_display position in control view config
                        if (answerDisplay) {
                            if (!currentPage.views) {
                                currentPage.views = {
                                    display: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                                    participant: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                                    control: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} }
                                };
                            }
                            if (!currentPage.views.control.local_element_configs[selectedElement.id]) {
                                currentPage.views.control.local_element_configs[selectedElement.id] = { config: {} };
                            }
                            currentPage.views.control.local_element_configs[selectedElement.id].answer_display_config = {
                                x: answerDisplay.x !== undefined && answerDisplay.x !== null ? answerDisplay.x : 0,
                                y: answerDisplay.y !== undefined && answerDisplay.y !== null ? answerDisplay.y : 0,
                                width: answerDisplay.width !== undefined && answerDisplay.width !== null ? answerDisplay.width : 600,
                                height: answerDisplay.height !== undefined && answerDisplay.height !== null ? answerDisplay.height : 300,
                                rotation: answerDisplay.rotation !== undefined && answerDisplay.rotation !== null ? answerDisplay.rotation : 0
                            };
                        }
                    }
                }
                
                // Save the is_question change to quiz structure
                currentPage = Editor.QuizStructure.setPageElement(currentPage, selectedElement);
                if (currentQuiz && currentQuiz.pages && currentQuiz.pages[currentPageIndex] !== currentPage) {
                    currentQuiz.pages[currentPageIndex] = currentPage;
                }
                
                if (selectedElement.is_question) {
                    self.activeTab = 'question';
                }
                self.render(); // Re-render to show/hide the Question tab
                self.renderCanvas(); // Re-render to show/hide child elements
                self.autosaveQuiz();
            };
            questionLabel.appendChild(questionCheckbox);
            const questionText = document.createElement('span');
            questionText.textContent = 'Is Question';
            questionLabel.appendChild(questionText);
            questionGroup.appendChild(questionLabel);
            container.appendChild(questionGroup);
            
            if (selectedElement.is_question) {
                const questionHint = document.createElement('div');
                questionHint.className = 'property-group';
                questionHint.style.cssText = 'color:#666;font-size:0.9rem;margin-bottom:0.5rem;';
                questionHint.textContent = 'Question settings are on the Question tab.';
                container.appendChild(questionHint);
            }
        }
        
        // Audio controls for audio/video elements (only on display view)
        if ((selectedElement.view === 'display' || !selectedElement.view) &&
            selectedElement.type !== 'music_timer' &&
            (selectedElement.type === 'audio' || selectedElement.media_type === 'audio' || 
             selectedElement.type === 'video' || selectedElement.media_type === 'video')) {
            const audioGroup = document.createElement('div');
            audioGroup.className = 'property-group';
            audioGroup.style.marginTop = '1rem';
            audioGroup.style.paddingTop = '1rem';
            audioGroup.style.borderTop = '1px solid #eee';
            
            const audioLabel = document.createElement('label');
            audioLabel.textContent = 'Audio Controls';
            audioLabel.style.display = 'block';
            audioLabel.style.marginBottom = '0.5rem';
            audioLabel.style.fontWeight = '500';
            audioGroup.appendChild(audioLabel);
            
            const audioContainer = document.createElement('div');
            const audio = document.createElement('audio');
            audio.controls = true;
            const audioSrc = selectedElement.media_url || selectedElement.src || (selectedElement.filename ? '/api/media/serve/' + selectedElement.filename : '');
            // Normalize URL to prevent mixed content errors (HTTP -> HTTPS or absolute -> relative)
            audio.src = normalizeMediaUrlSafe(audioSrc);
            audio.style.width = '100%';
            audioContainer.appendChild(audio);
            audioGroup.appendChild(audioContainer);
            container.appendChild(audioGroup);
        }
        
        // Media-specific properties
        if (['image', 'video', 'audio'].includes(selectedElement.type) || selectedElement.media_type) {
            const currentMediaUrl = selectedElement.media_url || selectedElement.url || selectedElement.src ||
                (selectedElement.file_name ? '/api/media/serve/' + selectedElement.file_name : '') ||
                (selectedElement.filename ? '/api/media/serve/' + selectedElement.filename : '');
            const mediaUrlGroup = document.createElement('div');
            mediaUrlGroup.className = 'property-group';
            const mediaUrlLabel = document.createElement('label');
            mediaUrlLabel.textContent = 'Media URL';
            const mediaUrlInput = document.createElement('input');
            mediaUrlInput.type = 'text';
            mediaUrlInput.value = currentMediaUrl;
            mediaUrlInput.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px;';
            mediaUrlInput.onchange = () => {
                const nextUrl = mediaUrlInput.value.trim();
                selectedElement.media_url = nextUrl;
                selectedElement.src = nextUrl;
                selectedElement.url = nextUrl;
                if (!selectedElement.properties || typeof selectedElement.properties !== 'object') {
                    selectedElement.properties = {};
                }
                selectedElement.properties.media_url = nextUrl;
                selectedElement.properties.src = nextUrl;
                selectedElement.properties.url = nextUrl;
                if (selectedElement.type === 'music_timer' && window.MusicTimer) {
                    window.MusicTimer.ensurePlayControls(selectedElement);
                }
                if (self.updateElementPropertiesInQuiz) {
                    self.updateElementPropertiesInQuiz(selectedElement);
                }
                if (self.renderCanvas) {
                    self.renderCanvas();
                } else {
                    self.updateElementDisplay();
                }
                self.autosaveQuiz();
            };
            mediaUrlGroup.appendChild(mediaUrlLabel);
            mediaUrlGroup.appendChild(mediaUrlInput);

            const changeMediaButton = document.createElement('button');
            changeMediaButton.type = 'button';
            changeMediaButton.textContent = 'Change media';
            changeMediaButton.style.cssText = 'margin-top: 0.5rem; padding: 0.4rem 0.8rem; cursor: pointer;';
            changeMediaButton.onclick = () => {
                const openModal = (window.Editor && Editor.MediaModal && Editor.MediaModal.open)
                    ? Editor.MediaModal.open.bind(Editor.MediaModal)
                    : (window.MediaModal && window.MediaModal.open ? window.MediaModal.open.bind(window.MediaModal) : null);
                if (!openModal) return;

                const currentType = selectedElement.media_type || selectedElement.type;
                const defaultTab = currentType === 'audio' ? 'audio' : (currentType === 'video' ? 'video' : 'images');
                openModal((selectedMedia) => {
                    if (!selectedMedia) return;
                    const nextUrl = selectedMedia.url || (selectedMedia.filename ? '/api/media/serve/' + selectedMedia.filename : '');
                    if (!nextUrl) return;

                    const nextType = selectedMedia.media_type || currentType;
                    selectedElement.media_url = nextUrl;
                    selectedElement.src = nextUrl;
                    selectedElement.url = nextUrl;
                    selectedElement.filename = selectedMedia.filename || '';
                    selectedElement.file_name = selectedMedia.filename || '';
                    selectedElement.media_type = nextType;
                    if (!selectedElement.properties || typeof selectedElement.properties !== 'object') {
                        selectedElement.properties = {};
                    }
                    selectedElement.properties.media_url = nextUrl;
                    selectedElement.properties.src = nextUrl;
                    selectedElement.properties.url = nextUrl;
                    selectedElement.properties.filename = selectedElement.filename;
                    selectedElement.properties.file_name = selectedElement.file_name;
                    selectedElement.properties.media_type = nextType;
                    if (selectedElement.type !== 'music_timer' && ['image', 'video', 'audio', 'media'].includes(selectedElement.type)) {
                        selectedElement.type = nextType;
                    }
                    if (selectedElement.type === 'music_timer' && window.MusicTimer) {
                        window.MusicTimer.ensurePlayControls(selectedElement);
                    }

                    if (self.updateElementPropertiesInQuiz) {
                        self.updateElementPropertiesInQuiz(selectedElement);
                    }
                    const currentQuiz = self.getCurrentQuiz ? self.getCurrentQuiz() : null;
                    const currentPageIndex = self.getCurrentPageIndex ? self.getCurrentPageIndex() : 0;
                    const page = currentQuiz && currentQuiz.pages && currentQuiz.pages[currentPageIndex];
                    if (page && page.elements && page.elements[selectedElement.id]) {
                        page.elements[selectedElement.id].type = selectedElement.type;
                    }

                    if (self.renderCanvas) {
                        self.renderCanvas();
                    }
                    if (typeof selectElement === 'function') {
                        selectElement(selectedElement);
                    } else if (Editor.PropertiesPanel && Editor.PropertiesPanel.render) {
                        Editor.PropertiesPanel.render();
                    }
                    self.autosaveQuiz();
                }, defaultTab);
            };
            mediaUrlGroup.appendChild(changeMediaButton);
            container.appendChild(mediaUrlGroup);
        }
        
        // Counter-specific properties
        if (selectedElement.type === 'counter' && Editor.PropertiesPanel && Editor.PropertiesPanel.renderCounterProperties) {
            Editor.PropertiesPanel.renderCounterProperties.call(self, container, selectedElement);
        }

        if (selectedElement.type === 'music_timer' && Editor.PropertiesPanel && Editor.PropertiesPanel.renderMusicTimerProperties) {
            Editor.PropertiesPanel.renderMusicTimerProperties.call(self, container, selectedElement);
        }
        
        // Draw background lives on the participant answer element
        if (selectedElement.type === 'answer_input' && selectedElement.parent_id) {
            const currentQuizForDraw = self.getCurrentQuiz && self.getCurrentQuiz();
            const currentPageIndexForDraw = self.getCurrentPageIndex && self.getCurrentPageIndex();
            const pageForDraw = currentQuizForDraw && currentQuizForDraw.pages && currentQuizForDraw.pages[currentPageIndexForDraw];
            const parentQuestion = pageForDraw && pageForDraw.elements && pageForDraw.elements[selectedElement.parent_id];
            const questionRecord = (window.QuestionUtils && pageForDraw)
                ? QuestionUtils.findQuestionOnPage(pageForDraw, selectedElement.question_id || selectedElement.parent_id)
                : null;
            const questionConfig = (questionRecord && questionRecord.question) || (parentQuestion && parentQuestion.question_config) || {};
            const parentType = questionConfig.question_type || (parentQuestion && parentQuestion.answer_type);
            if (parentQuestion && parentType === 'draw') {
                if (!parentQuestion.question_config) parentQuestion.question_config = {};
                const drawBgGroup = document.createElement('div');
                drawBgGroup.className = 'property-group';
                const drawBgLabel = document.createElement('label');
                drawBgLabel.textContent = 'Drawing background';
                drawBgGroup.appendChild(drawBgLabel);

                const parentIsImage = parentQuestion.type === 'image' || parentQuestion.media_type === 'image';
                const parentImageSrc = parentIsImage
                    ? (parentQuestion.media_url || parentQuestion.src ||
                        (parentQuestion.file_name ? '/api/media/serve/' + parentQuestion.file_name : '') ||
                        (parentQuestion.filename ? '/api/media/serve/' + parentQuestion.filename : '') ||
                        ((parentQuestion.properties && (parentQuestion.properties.media_url || parentQuestion.properties.src)) || ''))
                    : '';
                let currentMode = questionConfig.draw_background || '';
                if (!currentMode) currentMode = parentImageSrc ? 'picture' : 'blank';
                let currentPicture = questionConfig.draw_background_image || parentImageSrc || '';

                const saveDrawBackground = (mode, picture) => {
                    const nextMode = mode;
                    const nextPicture = mode === 'picture' ? (picture || '') : '';
                    if (window.QuestionUtils) {
                        QuestionUtils.ensureQuestions(parentQuestion);
                        const targetId = selectedElement.question_id || selectedElement.parent_id;
                        const match = (parentQuestion.questions || []).find(item => item.id === targetId) || parentQuestion.questions[0];
                        if (match) {
                            match.draw_background = nextMode;
                            match.draw_background_image = nextPicture;
                        }
                        QuestionUtils.syncPrimary(parentQuestion);
                    } else {
                        parentQuestion.question_config.draw_background = nextMode;
                        parentQuestion.question_config.draw_background_image = nextPicture;
                    }
                    parentQuestion.id = selectedElement.parent_id;
                    if (self.updateElementPropertiesInQuiz) {
                        self.updateElementPropertiesInQuiz(parentQuestion);
                    }
                    self.renderCanvas();
                    self.autosaveQuiz();
                };

                const modeRow = document.createElement('div');
                modeRow.style.cssText = 'display: flex; flex-direction: column; gap: 0.35rem; margin-top: 0.4rem;';

                const blankLabel = document.createElement('label');
                blankLabel.style.cssText = 'display: flex; align-items: center; gap: 0.4rem; cursor: pointer;';
                const blankRadio = document.createElement('input');
                blankRadio.type = 'radio';
                blankRadio.name = 'draw-background-' + selectedElement.id;
                blankRadio.checked = currentMode !== 'picture';
                blankRadio.onchange = () => {
                    if (blankRadio.checked) {
                        pictureBox.style.display = 'none';
                        saveDrawBackground('blank', '');
                    }
                };
                blankLabel.appendChild(blankRadio);
                blankLabel.appendChild(document.createTextNode('Blank canvas'));
                modeRow.appendChild(blankLabel);

                const pictureLabel = document.createElement('label');
                pictureLabel.style.cssText = 'display: flex; align-items: center; gap: 0.4rem; cursor: pointer;';
                const pictureRadio = document.createElement('input');
                pictureRadio.type = 'radio';
                pictureRadio.name = 'draw-background-' + selectedElement.id;
                pictureRadio.checked = currentMode === 'picture';
                pictureRadio.onchange = () => {
                    if (pictureRadio.checked) {
                        pictureBox.style.display = 'block';
                        saveDrawBackground('picture', currentPicture);
                    }
                };
                pictureLabel.appendChild(pictureRadio);
                pictureLabel.appendChild(document.createTextNode('Picture'));
                modeRow.appendChild(pictureLabel);
                drawBgGroup.appendChild(modeRow);

                const pictureBox = document.createElement('div');
                pictureBox.style.cssText = 'margin-top: 0.5rem; display: ' + (currentMode === 'picture' ? 'block' : 'none') + ';';
                const picturePreview = document.createElement('img');
                picturePreview.alt = 'Drawing background';
                picturePreview.style.cssText = 'max-width: 100%; max-height: 120px; object-fit: contain; display: ' + (currentPicture ? 'block' : 'none') + '; margin-bottom: 0.4rem; border: 1px solid #ccc; border-radius: 4px; background: white;';
                if (currentPicture) picturePreview.src = normalizeMediaUrlSafe(currentPicture);
                pictureBox.appendChild(picturePreview);

                const choosePictureBtn = document.createElement('button');
                choosePictureBtn.type = 'button';
                choosePictureBtn.textContent = currentPicture ? 'Change picture' : 'Choose picture';
                choosePictureBtn.style.cssText = 'padding: 0.4rem 0.8rem; cursor: pointer;';
                choosePictureBtn.onclick = function () {
                    const openModal = (window.Editor && Editor.MediaModal && Editor.MediaModal.open)
                        ? Editor.MediaModal.open.bind(Editor.MediaModal)
                        : null;
                    if (!openModal) return;
                    openModal(function (selectedMedia) {
                        if (!selectedMedia || selectedMedia.media_type !== 'image') return;
                        const value = selectedMedia.url || (selectedMedia.filename ? '/api/media/serve/' + selectedMedia.filename : '');
                        if (!value) return;
                        currentPicture = value;
                        pictureRadio.checked = true;
                        blankRadio.checked = false;
                        pictureBox.style.display = 'block';
                        picturePreview.src = normalizeMediaUrlSafe(value);
                        picturePreview.style.display = 'block';
                        choosePictureBtn.textContent = 'Change picture';
                        saveDrawBackground('picture', value);
                    }, 'images');
                };
                pictureBox.appendChild(choosePictureBtn);
                drawBgGroup.appendChild(pictureBox);
                container.appendChild(drawBgGroup);
            }
        }

        // Delete button
        const deleteGroup = document.createElement('div');
        deleteGroup.className = 'property-group';
        deleteGroup.style.marginTop = '1rem';
        deleteGroup.style.paddingTop = '1rem';
        deleteGroup.style.borderTop = '2px solid #eee';
        const deleteButton = document.createElement('button');
        deleteButton.textContent = 'Delete Element';
        deleteButton.className = 'btn';
        deleteButton.style.width = '100%';
        deleteButton.style.padding = '0.75rem';
        deleteButton.style.backgroundColor = '#dc3545';
        deleteButton.style.color = 'white';
        deleteButton.style.border = 'none';
        deleteButton.style.borderRadius = '4px';
        deleteButton.style.cursor = 'pointer';
        deleteButton.style.fontWeight = 'bold';
        deleteButton.addEventListener('mouseenter', () => {
            deleteButton.style.backgroundColor = '#c82333';
        });
        deleteButton.addEventListener('mouseleave', () => {
            deleteButton.style.backgroundColor = '#dc3545';
        });
        deleteButton.addEventListener('click', () => {
            if (self.deleteSelectedElement) {
                self.deleteSelectedElement();
            }
        });
        deleteGroup.appendChild(deleteButton);
        container.appendChild(deleteGroup);
    };
})();
