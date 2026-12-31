/**
 * Draw question type - Control mockup for editor
 */

var QuestionTypes = QuestionTypes || {};
QuestionTypes.Draw = QuestionTypes.Draw || {};

QuestionTypes.Draw.ControlMockup = (function() {
    const ControlView = QuestionTypes.Draw ? QuestionTypes.Draw.ControlView : null;

    function placeholderDrawing(color) {
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 160;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = color;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(30, 110);
        ctx.quadraticCurveTo(80, 20, 140, 90);
        ctx.quadraticCurveTo(180, 140, 210, 50);
        ctx.stroke();
        return canvas.toDataURL('image/png');
    }

    function render(container, options) {
        const mockParticipants = {
            participant1: { name: 'Alice', avatar: 'avatar_0' },
            participant2: { name: 'Bob', avatar: 'avatar_1' },
            participant3: { name: 'Charlie', avatar: 'avatar_2' }
        };

        const mockAnswers = {
            participant1: {
                answer: placeholderDrawing('#e53935'),
                submission_time: 12.5,
                correct: true,
                bonus_points: 5
            },
            participant2: {
                answer: placeholderDrawing('#1e88e5'),
                submission_time: 15.2,
                correct: false,
                bonus_points: 0
            }
        };

        const mockOptions = {
            questionId: options.questionId || 'mock-question',
            questionTitle: options.questionTitle || '',
            answers: mockAnswers,
            participants: mockParticipants,
            onMarkAnswer: null,
            imageSrc: options.imageSrc || '',
            question: options.question || null
        };

        if (ControlView) {
            ControlView.render(container, mockOptions);
        } else {
            console.error('Draw.ControlView not available');
        }
    }

    return { render: render };
})();
