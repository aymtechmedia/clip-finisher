## all
Every place in a plan is a word number from get_clip, so timing always follows the voice. Give the whole plan to set_plan and read the warnings it returns:
- `TOO SHORT`: a big word is on screen for under half a second. Join it to the words after it, or make it two or three words long.
- `HIDDEN`: the head covers the word. Choose a shorter word or give it another place.
- `HEAD CUT OFF`: the original footage cuts the top of the head off, and it shows as a flat edge. Choose another moment, or a wider shot of the same person.
- `COVERED`: a picture sits on words. Show it when those words are gone, or leave that line out of `beats`.
Then look with see_clip. A filler such as "you know what I mean" can be left out: it is heard but not captioned.

## words
A subtitle style shows every word by itself, a few at a time, and needs no pictures. The plan only says which words matter: those in `hero` of `beats` (written as below) get the colour, the size or the underline.
- Choose the one or two words that carry each phrase, never "the" or "of". What `lead` holds does not matter here, but every word still belongs to one place.
- `text_y` (9:16) and `text_y_wide` (16:9) move the middle of the words, in pixels from the top. Leave them out unless see_clip shows the words on something important: they are placed under the chin by themselves.
- Lines break by themselves, at commas and before small words. Leave a word out with fix_words when it should be heard but not shown.
- `cards` are ignored in these styles, and come back when the clip changes to Paper or a style with words behind the speaker.

## beats
`beats` is a list with one entry per phrase: `{"top":{"lead":[0,2],"hero":[3,3]},"low":{"lead":[4,7],"hero":[8,9]}}`. Each pair is the first and last word number.
- `top.hero` is the big word behind the head: one word, two short ones at most. `top.lead` is the words just before it.
- `low` is the second half of the phrase, on the chest: `low.hero` large, `low.lead` small above it. Leave `low` out when the phrase is short or a picture lands there.
- Every word belongs to one place only, in spoken order. Read only the big words aloud: the point should survive.
- `low_y` (default 1192) is where the chest line starts. Raise the number (1250) when it touches the chin or beard.

## marker
This style uses `marker`, not `beats`. `paras` lists the first word of each paragraph; `marks` lists the word ranges the highlighter runs over. About five marks; with more, none stand out.

## duet
This style uses `duet`, not `beats`: a list of phrases, each a stack of `lines`. A line is a list of `[kind, first word, last word]`: `i` thin italic (the way in), `b` tall capitals (the point), `y` lemon capitals (the punch, one per phrase). A phrase can set `width` when the speaker leans in.

## none
This style has no `beats`: the captions make themselves, one line above the head. What you write is `cards`.

## cards
`cards` are pictures and short texts on the chest. Any style except the subtitle styles can have them. Each has a `type`, `from` (the word it lands on) and `until` (the word it leaves on).
- `picture`: one drawing from search_pictures: `{"type":"picture","picture":"brain","from":12,"until":18}`. `h` is its size (default 470); `behind` puts a big word at its back.
- `row`: drawings side by side: `"items":[{"icon":"brain","name":"focus","at":12},{"icon":"heart","at":14}]`. `name` is optional. `"plus":true` and `"answer":{"text":"= love","at":16}` make a sum.
- `grid`: many small pictures, for "a lot of": `icons`, `cols`, `rows`.
- `title`: short words in lowercase: `text`, `small`. `big`: one year or number: `text`. `define`: `term` and `means`.
- `tree`: a `root` with `branches` (`name`, `icons`). `net`: a picture goes in and a name comes out: `icon`, `says`, `says_at`.
- `tag` and `stamp` are small labels on the top and bottom edge: `{"text":"2 GPUs","at":61}`.
- Show a thing when it is named, never before. One to three pictures in twenty seconds is plenty: leave the speaker alone for a second or two between them.
- The words on a card are ours. They must be true and must not go further than what the speaker says.
- `card_y` is where cards start: just under the chin, so the face is never covered.
