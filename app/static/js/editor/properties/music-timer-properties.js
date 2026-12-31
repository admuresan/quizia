// Music Timer properties: shape on General, play-control samples on Media.
(function () {
    'use strict';

    if (typeof Editor === 'undefined') window.Editor = {};
    if (!Editor.PropertiesPanel) Editor.PropertiesPanel = {};

    function fieldStyle() {
        return 'width:100%;padding:0.4rem;border:1px solid #ddd;border-radius:4px;box-sizing:border-box;';
    }

    let previewElementId = null;

    function stopPreview() {
        if (window.MusicTimerControl && window.MusicTimerControl.stopSample) {
            window.MusicTimerControl.stopSample();
        }
    }

    function redrawCanvas(self) {
        if (self.renderCanvas) self.renderCanvas({ skipProperties: true });
    }

    function commit(self, selectedElement) {
        if (!selectedElement.properties) selectedElement.properties = {};
        selectedElement.properties.shape = selectedElement.shape || selectedElement.properties.shape || 'rectangle';
        selectedElement.properties.fill_color = selectedElement.fill_color || selectedElement.properties.fill_color || '#ddd';
        selectedElement.properties.border_color = selectedElement.border_color || selectedElement.properties.border_color || '#999';
        selectedElement.properties.border_width = selectedElement.border_width != null ? selectedElement.border_width : (selectedElement.properties.border_width || 2);
        if (self.updateElementPropertiesInQuiz) self.updateElementPropertiesInQuiz(selectedElement);
        redrawCanvas(self);
        if (self.autosaveQuiz) self.autosaveQuiz();
    }

    function pageElement(self, elementId) {
        const quiz = self.getCurrentQuiz ? self.getCurrentQuiz() : null;
        const index = self.getCurrentPageIndex ? self.getCurrentPageIndex() : 0;
        const page = quiz && quiz.pages ? quiz.pages[index] : null;
        return page && page.elements ? page.elements[elementId] : null;
    }

    function saveControls(self, element, list) {
        if (!element.properties || typeof element.properties !== 'object') element.properties = {};
        element.properties.play_controls = list;
        element.play_controls = list;
        if (self.updateElementPropertiesInQuiz && element.id) {
            self.updateElementPropertiesInQuiz(element);
        } else if (element.id) {
            const pageEl = pageElement(self, element.id);
            if (pageEl) {
                if (!pageEl.properties) pageEl.properties = {};
                pageEl.properties.play_controls = list;
                pageEl.play_controls = list;
            }
        }
        const selected = self.getSelectedElement ? self.getSelectedElement() : null;
        if (selected && selected.id === element.id) {
            if (!selected.properties) selected.properties = {};
            selected.properties.play_controls = list;
            selected.play_controls = list;
        }
        redrawCanvas(self);
        if (self.autosaveQuiz) self.autosaveQuiz();
    }

    function samplesHost() {
        return document.getElementById('music-timer-samples-list');
    }

    function refreshSamples(self) {
        const host = samplesHost();
        const content = document.querySelector('.properties-content');
        const scrollTop = content ? content.scrollTop : 0;
        if (!host || !Editor.PropertiesPanel.renderMusicTimerSamples) {
            if (self.render) self.render();
            return;
        }
        host.innerHTML = '';
        Editor.PropertiesPanel.renderMusicTimerSamples.call(self, host);
        if (content) content.scrollTop = scrollTop;
    }

    function openCountdownModal(self, element, control) {
        const existing = document.getElementById('music-timer-countdown-modal');
        if (existing) existing.remove();
        const overlay = document.createElement('div');
        overlay.id = 'music-timer-countdown-modal';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.35);z-index:4000;display:flex;align-items:center;justify-content:center;';
        const box = document.createElement('div');
        box.style.cssText = 'background:white;padding:1rem;border-radius:8px;width:320px;display:flex;flex-direction:column;gap:0.6rem;';
        const title = document.createElement('div');
        title.textContent = 'Countdown settings';
        title.style.cssText = 'font-weight:600;';
        box.appendChild(title);

        function persistControl() {
            const list = window.MusicTimer.playControls(element);
            const index = list.findIndex(function (item) { return item.id === control.id; });
            if (index >= 0) list[index] = control;
            saveControls(self, element, list);
        }

        function addSelect(labelText, value, options, onChange) {
            const label = document.createElement('label');
            label.textContent = labelText;
            const select = document.createElement('select');
            select.style.cssText = fieldStyle();
            options.forEach(function (item) {
                const option = document.createElement('option');
                option.value = item;
                option.textContent = item;
                select.appendChild(option);
            });
            select.value = value || options[0];
            select.onchange = function () { onChange(select.value); persistControl(); };
            box.appendChild(label);
            box.appendChild(select);
        }

        function addInput(labelText, value, onChange) {
            const label = document.createElement('label');
            label.textContent = labelText;
            const input = document.createElement('input');
            input.type = labelText === 'Text size' ? 'number' : 'text';
            input.value = value;
            input.style.cssText = fieldStyle();
            input.onchange = function () { onChange(input.value); persistControl(); };
            box.appendChild(label);
            box.appendChild(input);
        }

        addSelect('Font', control.font_family || 'Arial', window.MusicTimer.FONTS, function (value) {
            control.font_family = value;
        });
        const colorLabel = document.createElement('label');
        colorLabel.textContent = 'Text colour';
        box.appendChild(colorLabel);
        if (Editor.ColorPicker && Editor.ColorPicker.createButton) {
            box.appendChild(Editor.ColorPicker.createButton(control.text_color || '#000000', function (color) {
                control.text_color = color;
                persistControl();
            }, function () { return self.getCurrentQuiz ? self.getCurrentQuiz() : null; }));
        }
        addInput('Text size', control.text_size || 24, function (value) {
            const size = parseFloat(value);
            if (size > 0) control.text_size = size;
        });
        addInput('Prefix', control.prefix || '', function (value) { control.prefix = value; });
        addInput('Suffix', control.suffix || '', function (value) { control.suffix = value; });

        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = 'Done';
        close.style.cssText = 'align-self:flex-end;padding:0.4rem 0.8rem;cursor:pointer;';
        close.onclick = function () {
            overlay.remove();
            persistControl();
        };
        box.appendChild(close);
        overlay.appendChild(box);
        overlay.addEventListener('click', function (event) {
            if (event.target === overlay) close.onclick();
        });
        document.body.appendChild(overlay);
    }

    function renderSampleCards(self, container, element) {
        const controls = window.MusicTimer.hasSong(element)
            ? window.MusicTimer.ensurePlayControls(element)
            : window.MusicTimer.playControls(element);

        if (!window.MusicTimer.hasSong(element)) {
            const empty = document.createElement('div');
            empty.style.cssText = 'color:#666;font-size:0.9rem;';
            empty.textContent = 'Choose a song on the General tab to add play controls.';
            container.appendChild(empty);
            return;
        }

        const collapse = window.Editor && Editor.PlaybackCollapse;

        controls.forEach(function (control, index) {
            const card = document.createElement('div');
            card.style.cssText = 'border:1px solid #ddd;border-radius:6px;padding:0.6rem;margin-top:0.6rem;display:flex;flex-direction:column;gap:0.35rem;background:white;';
            const controlTitle = window.MusicTimer.controlLabel
                ? window.MusicTimer.controlLabel(control, index)
                : ('Play ' + (index + 1));
            const header = collapse ? collapse.makeHeader(controlTitle) : document.createElement('div');
            if (!collapse) {
                header.textContent = controlTitle;
                header.style.cssText = 'font-weight:600;';
            } else {
                const titleEl = header.querySelector('.playback-collapse-title');
                if (titleEl) titleEl.style.fontSize = '0.95rem';
            }
            const body = document.createElement('div');
            body.className = 'playback-collapse-body';
            body.style.cssText = 'display:flex;flex-direction:column;gap:0.35rem;';
            if (collapse) {
                collapse.attach(self, card, header, body, 'sample-control', element.id + ':' + control.id);
            } else {
                card.appendChild(header);
                card.appendChild(body);
            }

            if (window.MusicTimerControl && window.MusicTimerControl.createSamplePlayer) {
                body.appendChild(window.MusicTimerControl.createSamplePlayer(element, control));
            }
            function bind(labelText, key, placeholder) {
                const label = document.createElement('label');
                label.textContent = labelText;
                const input = document.createElement('input');
                input.type = key === 'name' ? 'text' : 'number';
                input.step = '0.1';
                input.placeholder = placeholder || '';
                input.value = control[key] == null ? '' : control[key];
                input.style.cssText = fieldStyle();
                input.onchange = function () {
                    control[key] = input.value;
                    const list = window.MusicTimer.playControls(element);
                    list[index] = control;
                    saveControls(self, element, list);
                    if (key === 'name' && collapse) {
                        const titleEl = header.querySelector('.playback-collapse-title');
                        if (titleEl) titleEl.textContent = window.MusicTimer.controlLabel(control, index);
                    }
                    if (window.MusicTimerControl && window.MusicTimerControl.refreshSamplePlayers) {
                        window.MusicTimerControl.refreshSamplePlayers(element);
                    }
                };
                body.appendChild(label);
                body.appendChild(input);
            }
            bind('Name', 'name');
            bind('Start (seconds)', 'start', '0');
            bind('End (seconds)', 'end', 'End of file');
            bind('Fade out (seconds)', 'fade', 'No fade');

            const checkRow = document.createElement('label');
            checkRow.style.cssText = 'display:flex;align-items:center;gap:0.4rem;';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = !!control.show_countdown;
            checkbox.onchange = function () {
                control.show_countdown = checkbox.checked;
                const list = window.MusicTimer.playControls(element);
                list[index] = control;
                saveControls(self, element, list);
                refreshSamples(self);
            };
            checkRow.appendChild(checkbox);
            checkRow.appendChild(document.createTextNode('Show countdown'));
            body.appendChild(checkRow);

            if (control.show_countdown) {
                const indent = document.createElement('div');
                indent.style.cssText = 'margin-left:1.2rem;display:flex;flex-direction:column;gap:0.35rem;';
                function bindCount(labelText, key, placeholder) {
                    const label = document.createElement('label');
                    label.textContent = labelText;
                    const input = document.createElement('input');
                    input.type = 'number';
                    input.step = '0.1';
                    input.placeholder = placeholder || '';
                    input.value = control[key] == null ? '' : control[key];
                    input.style.cssText = fieldStyle();
                    input.onchange = function () {
                        control[key] = input.value;
                        const list = window.MusicTimer.playControls(element);
                        list[index] = control;
                        saveControls(self, element, list);
                    };
                    indent.appendChild(label);
                    indent.appendChild(input);
                }
                bindCount('Start value', 'countdown_start');
                bindCount('Increment', 'countdown_increment');
                bindCount('End', 'countdown_end', 'Goes to end');
                const modalBtn = document.createElement('button');
                modalBtn.type = 'button';
                modalBtn.textContent = 'Countdown settings';
                modalBtn.style.cssText = 'padding:0.35rem 0.6rem;cursor:pointer;';
                modalBtn.onclick = function () { openCountdownModal(self, element, control); };
                indent.appendChild(modalBtn);
                body.appendChild(indent);
            }
            container.appendChild(card);
        });

        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.textContent = '+';
        addBtn.title = 'Add play control';
        addBtn.style.cssText = 'margin-top:0.6rem;padding:0.35rem 0.8rem;cursor:pointer;';
        addBtn.onclick = function () {
            const list = window.MusicTimer.playControls(element);
            const next = window.MusicTimer.defaultPlayControl();
            list.push(next);
            if (collapse) {
                collapse.setExpanded(self, 'sample-element', element.id, true);
                collapse.setExpanded(self, 'sample-control', element.id + ':' + next.id, true);
            }
            saveControls(self, element, list);
            refreshSamples(self);
        };
        container.appendChild(addBtn);
    }

    Editor.PropertiesPanel.renderMusicTimerProperties = function (container, selectedElement) {
        if (!selectedElement || selectedElement.type !== 'music_timer' || !window.MusicTimer) return;
        if (previewElementId && previewElementId !== selectedElement.id) stopPreview();
        previewElementId = selectedElement.id;
        const self = this;
        if (!selectedElement.properties) selectedElement.properties = {};
        const props = selectedElement.properties;
        selectedElement.shape = props.shape || selectedElement.shape || 'rectangle';
        selectedElement.fill_color = props.fill_color || selectedElement.fill_color || '#ddd';
        selectedElement.border_color = props.border_color || selectedElement.border_color || '#999';
        selectedElement.border_width = props.border_width != null ? props.border_width : (selectedElement.border_width || 2);

        const group = document.createElement('div');
        group.className = 'property-group';
        group.style.cssText = 'margin-top:1rem;padding-top:1rem;border-top:1px solid #eee;';
        const heading = document.createElement('label');
        heading.textContent = 'Music Timer';
        heading.style.cssText = 'display:block;margin-bottom:0.75rem;font-weight:600;color:#2196F3;';
        group.appendChild(heading);

        const shapeLabel = document.createElement('label');
        shapeLabel.textContent = 'Shape';
        const shapeSelect = document.createElement('select');
        shapeSelect.style.cssText = fieldStyle();
        ['rectangle', 'circle', 'triangle'].forEach(function (shape) {
            const option = document.createElement('option');
            option.value = shape;
            option.textContent = shape.charAt(0).toUpperCase() + shape.slice(1);
            shapeSelect.appendChild(option);
        });
        shapeSelect.value = selectedElement.shape;
        shapeSelect.onchange = function () {
            selectedElement.shape = shapeSelect.value;
            props.shape = shapeSelect.value;
            commit(self, selectedElement);
        };
        group.appendChild(shapeLabel);
        group.appendChild(shapeSelect);

        [['Fill colour', 'fill_color', '#ddd'], ['Border colour', 'border_color', '#999']].forEach(function (item) {
            const label = document.createElement('label');
            label.textContent = item[0];
            label.style.display = 'block';
            label.style.marginTop = '0.6rem';
            group.appendChild(label);
            if (Editor.ColorPicker && Editor.ColorPicker.createButton) {
                group.appendChild(Editor.ColorPicker.createButton(selectedElement[item[1]] || item[2], function (color) {
                    selectedElement[item[1]] = color;
                    props[item[1]] = color;
                    commit(self, selectedElement);
                }, function () { return self.getCurrentQuiz ? self.getCurrentQuiz() : null; }));
            }
        });

        const borderLabel = document.createElement('label');
        borderLabel.textContent = 'Border width';
        borderLabel.style.display = 'block';
        borderLabel.style.marginTop = '0.6rem';
        const borderInput = document.createElement('input');
        borderInput.type = 'number';
        borderInput.min = '0';
        borderInput.value = selectedElement.border_width;
        borderInput.style.cssText = fieldStyle();
        borderInput.onchange = function () {
            selectedElement.border_width = parseInt(borderInput.value, 10) || 0;
            props.border_width = selectedElement.border_width;
            commit(self, selectedElement);
        };
        group.appendChild(borderLabel);
        group.appendChild(borderInput);
        container.appendChild(group);
    };

    Editor.PropertiesPanel.renderMusicTimerSamples = function (container) {
        const self = this;
        const quiz = self.getCurrentQuiz ? self.getCurrentQuiz() : null;
        const index = self.getCurrentPageIndex ? self.getCurrentPageIndex() : 0;
        const page = quiz && quiz.pages ? quiz.pages[index] : null;
        if (!page || !page.elements || !window.MusicTimer) return;

        const timers = Object.keys(page.elements).filter(function (elementId) {
            return page.elements[elementId] && page.elements[elementId].type === 'music_timer';
        });
        if (!timers.length) {
            const empty = document.createElement('p');
            empty.style.cssText = 'color: #666; font-style: italic; font-size: 0.9rem; padding: 0.5rem;';
            empty.textContent = 'No Music Timer samples on this page';
            container.appendChild(empty);
            return;
        }

        timers.forEach(function (elementId) {
            const stored = page.elements[elementId];
            const element = Object.assign({ id: elementId }, stored, {
                properties: stored.properties || {},
                type: 'music_timer'
            });
            const block = document.createElement('div');
            block.style.cssText = 'border: 1px solid #ddd; border-radius: 6px; padding: 1rem; background: #f9f9f9; margin-bottom: 0.75rem; display: flex; flex-direction: column; gap: 0.5rem;';
            let displayName = stored.element_name || '';
            if (!displayName) {
                displayName = 'music_timer' + (timers.indexOf(elementId) + 1);
            }
            const collapse = window.Editor && Editor.PlaybackCollapse;
            const header = collapse ? collapse.makeHeader(displayName) : document.createElement('div');
            if (!collapse) {
                header.textContent = displayName;
                header.style.cssText = 'font-weight: 600; font-size: 1rem; color: #333;';
            }
            const body = document.createElement('div');
            body.className = 'playback-collapse-body';
            body.style.cssText = 'display: flex; flex-direction: column;';
            if (collapse) {
                collapse.attach(self, block, header, body, 'sample-element', elementId);
            } else {
                block.appendChild(header);
                block.appendChild(body);
            }
            renderSampleCards(self, body, element);
            container.appendChild(block);
        });
    };
})();
