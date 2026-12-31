# Music Timer

## Purpose

Music Timer is a Special display element. It draws a shape on the display, plays a chosen song, and can show a counting number while a clip of that song plays.

It is added from the editor Elements list, under Special, beside Counter.

## Display element

The element lives on the display view.

It inherits shape appearance from the existing shape elements:

- Shape can be chosen the same way Counter chooses a shape: circle, triangle, or rectangle.
- Fill colour, border colour, and border width can be chosen the same way as a shape.
- Position, size, rotation, visibility, and element name work like other display elements.

The shape is what the audience sees. The song itself is not shown as a separate audio box.

## Media section

The Media tab has two headings.

**Auto play controls** is the existing media playback setup: start method, timer trigger, and delay.

**Samples** holds the Music Timer play controls. Each play control has its sample player and the clip settings. Playing a sample with Show countdown also draws the counting number on the Music Timer shape on the page.

Song choice stays on the General tab, with Media URL and Change media.

Selecting a song uses the existing audio media picker.

When a song is first selected, one play control is created. Every box on that control starts empty.

The user can edit that play control and add more with a plus button. Each play control can be named.

Play-control editing stays under Samples. Changing a play control keeps the Media tab scrolled where it was. The control page does not edit start, end, fade, or countdown settings.

On the Media tab, each Auto play element, each Samples element, and each play control can be collapsed. They start collapsed. Expanding or collapsing is remembered across reloads. Adding a play control opens that control and its element.

## Play control fields

Each play control has:

- Name
- Start, in seconds
- End, in seconds
- Fade out, in seconds
- Show countdown checkbox

Empty values:

- Empty start means `0`.
- Empty end means the end of the file.
- Empty fade means no fade.

A newly created play control, with every box empty, plays the whole song from the beginning to the end.

Start and end may include fractions of a second. End must be after start. If end is past the file length, playback stops at the end of the file.

## Fade

If fade out is blank, volume stays at full for the whole clip.

If fade out is a number of seconds, volume falls from full to silent over the last part of the clip. The fade ends at the configured end. If end is empty, the fade ends at the end of the file.

The fade length is the number in the fade box. If that number is longer than the clip, the fade covers the whole clip.

## Countdown

Each play control has a Show countdown checkbox.

When the checkbox is off, that clip plays with no number on the shape.

When the checkbox is on, an indented line appears under that play control. The line contains:

- Start value, default `0`
- Increment, default `0.1`
- End, empty by default
- A button that opens the countdown settings modal

The counter is independent of the song timestamp. A clip that starts at 30 seconds in the song still starts the number at the configured start value.

When that play control is pressed:

1. The clip starts.
2. The number starts at the start value.
3. The number rises by the increment as the clip plays.
4. The number stops when the clip ends, or when it reaches End if End is filled in. An empty End lets the number keep going until the clip ends.

Increment `0.1` means the displayed number advances by `0.1` for each `0.1` seconds of clip playback. The displayed precision follows the increment, the same way Counter formats its value.

Only the clip currently playing can show a number. After the clip ends, the number stays at its final value until another play control starts or the page changes.

## Countdown settings modal

The button on the indented countdown line opens a modal for that play control's number.

The modal inherits Counter appearance options, and adds font:

- Font
- Text colour
- Text size
- Prefix
- Suffix

These settings belong to that play control. They style the number drawn on the Music Timer shape. They do not replace the shape fill or border.

Start value, increment, and end stay on the indented line. They are not moved into the modal.

## Control page

The control view does not show a separate Music Timer element. The Music Timer appears only in the Element Visibility panel, in the same place as its order on the Visibility pane.

Under that visibility row, each play control is its own line. The line uses the play control name. If the name is empty, the line uses a numbered label such as Play 1.

Each line has a play button. Pressing it starts that clip on the display. Pressing the same line again stops that clip.

Pressing a different line stops the current clip and starts the new one.

The control page does not show start, end, fade, or countdown fields.

## Runtime

Music Timer uses the same display audio path as other songs: the file is loaded and decoded before playback, and playback starts only when the display is ready to play.

The countdown starts when the clip actually starts playing, not when the control button is pressed.

In the editor, pressing play on a sample play control also shows that countdown on the Music Timer shape, using the same start, increment, end, and appearance as the display.

If the Music Timer is also marked as a question, it stays a question and keeps its question settings. Changing the song or a play control does not remove those question links.

A stopwatch question on a Music Timer can start when a clip plays. Choosing On Play shows a Play Control dropdown under Timer Start Method. That dropdown lists the Music Timer play controls. The participant stopwatch starts only when the chosen play control starts on the display. Other play controls leave that stopwatch waiting. If several display pages are open, the start still comes from the display playback of that chosen control.

## Saving

Every change is saved to the quiz as soon as it is made: shape, colours, song, play controls, countdown settings, and modal appearance.

Saving a question title or other question field must not restore an older song or older play-control settings.

## Defaults

| Setting | Default |
| --- | --- |
| Shape | Rectangle |
| Song | None until chosen |
| Play controls | One control after a song is chosen |
| Play control name | Empty |
| Start | Empty, treated as `0` |
| End | Empty, treated as the end of the file |
| Fade out | Empty, no fade |
| Show countdown | Off |
| Countdown start value | `0` |
| Countdown increment | `0.1` |
| Countdown end | Empty, continues until the clip ends |
| Countdown font | Same default as other display text |
| Countdown text colour | `#000000` |
| Countdown text size | `24` |
| Prefix | Empty |
| Suffix | Empty |
