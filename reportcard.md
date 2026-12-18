# UltraTextGen Report Card

A living record of meaningful improvements made to UltraTextGen.

We regularly test, improve and expand the site based on user needs, quality checks and real world usage. Each entry says what became better, who it helps, why it matters and how big the change was. When an improvement fixed something that was broken, we say so.

Newest entries come first. Numbers are only given where we could count them.

---

## November 2026

### 29 November 2026

UltraTextGen now has separate counters for X posts, Chinese text, text messages and sentences.

The character counter already checked text against many platforms on one page. Four new pages each do one job. The X character counter opens on the count X applies to a post, 280 in all with every link counted as 23 and every emoji or Chinese, Japanese or Korean character as 2, and checks a bio against 160 and a display name against 50 in their own boxes beside it. The Chinese character counter shows Chinese characters, Chinese punctuation, other characters and words as separate figures, so a student or writer with a limit set in Chinese characters is not thrown off by punctuation or English words in the text. The SMS character counter shows whether a text fits in one message, 160 characters for one and 153 per part after that, or 70 and 67 once it contains an emoji, a curly quote or another character outside the basic SMS set, and it names the character that caused the switch. The sentence counter counts sentences, paragraphs and lines, treats the Chinese and Japanese full stop 。 as the end of a sentence, and says on the page where its count can differ from a reader's, such as after "Dr." or inside "3.5". The Traditional Chinese counter also gained the three Chinese figures.

### 29 November 2026

A new frequency counter shows how often each letter, character or word appears in a text.

Paste a text into the word, letter and character frequency counter and it lists every letter, character or word with its count and its share of the total, most frequent first. Before, UltraTextGen's counters gave totals only. Students checking a cipher or a language exercise, and writers looking for overused words, can now see the breakdown without building a spreadsheet. Capitals are counted with their small letters unless you ask to keep them apart, accented letters can be counted with or without their accents, and an emoji made of several parts counts as one character. Japanese, Chinese and Thai text is split into words even though it has no spaces, in browsers that support it. The table can be copied or downloaded as a CSV file. The counting happens in your browser, and the text is never uploaded or stored.

### 29 November 2026

The character counter can now rejoin lines broken by an email or a PDF.

Text copied from an email or a PDF often arrives with a line break at the end of every line. The character counter now offers a "Join wrapped lines" button when it sees such text. The button joins the lines back into paragraphs, keeps the blank lines between paragraphs, leaves bulleted and numbered lists as they are, and mends a word split by a hyphen at the end of a line, so "infor-" and "mation" become "information". Before, none of the counter's fixes joined a single line break inside a paragraph, so this had to be done by hand. People pasting copied text into a post, a form or a message get clean paragraphs in one press, and Undo brings the original back. The button is on the English counters and on the counter in 15 other languages. It is not yet on the Japanese, Thai and Traditional Chinese counters.

### 29 November 2026

The character counter's X post count now treats links and accents the way X does.

The X post count used to miss links typed without "https://". An address such as example.com was counted as 11 characters when X counts every link as 23, so a post could look as if it fitted and then be refused by X. Those links now count as 23. A file name such as file.txt is still counted as ordinary text, and a full stop or comma right after a link is no longer counted as part of the link. A letter whose accent was typed as a separate mark used to cost 2 and now costs 1, as it does on X. People writing posts close to the 280 limit get the figure X will apply. The change covers the X post count on the X character counter, the main counter and its translated versions.

### 29 November 2026

Stray `&amp;` code and wrong "English page" labels were removed from German, French and Dutch pages.

On 10 German and French symbol collection pages, the heading of a link card showed the code `&amp;` where an "&" belonged, as in "Kaomoji `&amp;` Text-Emoticons". The same code appeared in one French FAQ answer about group names and in the titles shown when 17 German and Dutch collection pages were shared on social media. All of these now show a plain "&". On 49 Dutch symbol pages, 54 link descriptions said the linked page was in English when the link already went to a Dutch page, so a reader could have skipped a page written in their own language. Those labels are gone. A card on the Dutch anger symbol page described a glitch text tool but linked to a different tool in English, and it now goes to the Dutch Zalgo text generator. A link on the Finnish italic text page and a link on the Italian star symbols page, which both led to English pages, now lead to the Finnish home page and the Italian moon symbols page.

### 28 November 2026

A new UltraTextGen page explains the five emoji accepted for Unicode 19.0 and offers emoji that work today in their place.

On 27 October 2026 Unicode accepted five new emoji: Orchid, Vulture, Ornate Bottle, Inukshuk and Eyes Looking Right. No phone or computer can show them yet, so copying one would paste an empty box. The Unicode 19.0 new emoji page says what each one is, gives the closest emoji that already work, such as 🦅 for Vulture and 👀➡️ for Eyes Looking Right, ready to copy, and says when the standard is due: 15 September 2027. The arrival dates on phones are labelled as estimates based on earlier releases, and the page says what could still change before the list is final. People who heard about the new emoji can find out when they will be usable and post a stand-in now.

### 26 November 2026

UltraTextGen's heart, arrow and special character collections are now available in 13 more languages, with a symbol library home page in 10 of them.

People who search in Czech, Slovak, Hungarian, Romanian, Finnish, Croatian, Ukrainian, Malay, Danish, Norwegian, Swedish, Hindi or Filipino can now copy hearts, arrows and special characters from pages written in their own language instead of an English page. In all, 27 new collection pages were added: 8 heart symbol pages, 10 arrow symbol pages and 9 special character pages. Czech, Slovak, Hungarian, Romanian, Finnish, Croatian, Ukrainian, Malay, Hindi and Filipino also gained a symbol library home page that lists every collection in that language, and the footer of each page in those languages now links to it instead of the English library. The Hindi and Filipino pages and some of the Malay, Slovak and Romanian pages are a trial: they will be checked after 90 days to see whether people use them.

### 26 November 2026

More copy buttons across UltraTextGen now say "Copied" only when the text really reached the clipboard.

On 17 November most copy buttons stopped claiming a copy the browser had refused. Several tools still showed "Copied" when nothing had been copied, so a visitor could paste and find nothing. These now report a failed copy instead, in the page's own language: the Zalgo glitch text buttons in 13 languages, the copy-and-paste letter cards on the graffiti letters printables in 10 languages, the hiragana and katakana charts in English and Korean, the Korean name romanizer, the pirate and Old English translators, the Indonesian fancy letters A to Z page, Copy SVG on the curved text and old Roblox font tools, and the scrolling text embed code. A failed copy on the Zalgo glitch text image description, which used to do nothing at all, now says so too.

### 26 November 2026

Labels, hints and small grey text across UltraTextGen are now easier to read, in light and dark mode.

The pale grey used for form labels, hints, filter tags, counter figures and similar small text was too faint against its background in both themes, below the contrast that accessibility guidelines recommend for readable text. It was 2.43 to 1 on the light page background and 3.75 to 1 on the dark one, where 4.5 to 1 is the minimum. The grey is now 4.52 to 1 in light mode and 6.96 to 1 in dark mode, so people with low vision, or reading on a phone in bright light, can read labels such as "Print size" and "Apply style to" without straining. In dark mode, the Name and Date line on the worksheet preview had also been drawn in light grey on white paper, which made it almost invisible on screen. It is now dark, as it always was in the printed PDF.

### 26 November 2026

The site search on Arabic pages now finds a symbol when the word is typed without the Arabic article.

Arabic writes the article "al" onto the front of a noun, so a page about hearts is titled with القلب. Before, the search box on Arabic pages matched only the start of a word, so searching for قلب, the way most people type "heart", found nothing. The Arabic search now also matches words that begin with the article, or with it and a short prefix such as و or ب, so everyday Arabic searches find the right collections. Searches in other languages give the same results as before.

### 23 November 2026

The old Roblox font tool no longer cuts off Korean, Japanese and Chinese names in the downloaded image.

The old Roblox font tool sized its downloaded picture as if every character were as wide as a Latin letter. Korean, Japanese and Chinese characters are about twice as wide, so a name written in them ran past the edge and was cropped in both the SVG and PNG downloads. The picture is now sized for wide characters, so players with a Korean, Japanese or Chinese name get the whole name in the image. Latin names come out exactly as before. A very long run of wide Latin letters such as W or M can still be clipped slightly in the chat style.

### 23 November 2026

The curved text tool now explains why its SVG can look blank in Cricut Design Space, and what to use instead.

The curved text tool's SVG download keeps the words as live text in a system font. Cricut Design Space and some other cutting machine apps import live text as empty, so a crafter could load the file and see nothing to cut. The curved text tool's questions section now says so, in English and French, and gives two ways round it: download the PNG instead, or turn the text into outlines in a vector editor before importing.

### 23 November 2026

The small caps, superscript and subscript generators now say which letters a style leaves unchanged.

Not every letter has a small caps, superscript or subscript version, so some letters stay as ordinary ones. Before, nothing pointed this out: a visitor who typed "Quick" on the small caps page copied "Qᴜɪᴄᴋ" without noticing that the Q was a normal capital. On the English small caps, superscript and subscript pages, each result card now adds a plain line when that happens, such as "Q stays a regular letter here." or "H and O stay regular letters here.", so people can choose another style before they paste. The subscript generator page also used to suggest that any chemical formula would work. It now says that formulas such as H2O, CO2 and C6H12O6 come out right, but an element with two letters, such as the Na in NaCl, loses its second letter to a subscript, and an ion's charge is lowered instead of raised.

### 23 November 2026

The Snapchat font pages now give Snapchat's username rules correctly, in nine languages.

The Snapchat font pages said a username may contain hyphens, underscores and full stops, but Snapchat allows only one of these symbols in a username, and does not allow a username that is or includes a phone number. A name built from that advice could be refused when someone tried to claim it. The Snapchat font pages in English, German, French, Indonesian, Italian, Dutch, Polish, Arabic and Turkish, and the Snapchat symbols collection, now state both rules. The Indonesian page also now lists the underscore, which it had left out.

### 23 November 2026

The French and German case converters now keep short words in lowercase when converting to Title Case.

Before, Title Case on the French and German case converter pages capitalised every word, following an English habit, so "la communauté de l'anneau" became "La Communauté De L'anneau". The French case converter now keeps short words such as le, la, de, et and à in lowercase, giving "La Communauté de l'Anneau". The German case converter keeps der, die, das, und, oder, von and mit in lowercase, so "der hund und die katze" becomes "Der Hund und die Katze". The German page says plainly that it cannot recognise nouns, so every other word is still capitalised. French and German writers get titles closer to their own language's rules without fixing each word by hand.

### 19 November 2026

The character counter can now check text against a limit you set yourself, and several of its platform limits were corrected.

Application forms, job boards and client briefs often have their own character limit that no platform list covers. The character counter now offers "Your own limit" as the last choice in the platform list: type the number and choose whether it counts characters with spaces, without spaces, or bytes. The fit check and the Trim to fit button then work to that number, and the counter remembers the limit on the device but never the text. The option is available on the English counter and its translated versions. Three limits were also wrong. The counter said a WhatsApp About could hold 139 characters, when WhatsApp allows 50 plus one emoji, so an About that looked fine here could be refused in the app. That figure is now correct in the counter and on the English and translated bio pages. X counts every emoji as 2 characters, but the counter counted a family emoji as 11 and a flag as 4, so a post X would accept could look too long. Those now count as 2. And 17 translated counter pages still gave a Pinterest pin description 500 characters, where the English page and Pinterest give 800.

### 19 November 2026

The bulletin board letters maker now says which characters will be left off before anything prints.

The bulletin board letters maker prints at most 12 characters, one letter per set of sheets. Before, a longer word or name was cut without any message, so a teacher could print a full set of sheets and only then find letters missing. A name typed with separate accent marks or an emoji could also be cut in the middle, leaving a bare accent on its own sheet. The bulletin board letters maker now shows a line under the box that names the characters left off and the word the sheets will spell, and it keeps accented letters and emoji whole. Text of 12 characters or fewer prints exactly as it did before.

### 18 November 2026

Kazakh speakers can now use five UltraTextGen tools in Kazakh.

The font generator home page, the nickname generator, the word and character counter, invisible text and strikethrough text are now available in Kazakh, and the language switcher on the English home page now links to the Kazakh home page. People writing in Kazakh can style a name or a bio, check a text's length and find nickname ideas without switching to a page in Russian or English. The Kazakh pages say plainly what works: strikethrough, underline and overline styles mark every Kazakh letter, including ә, ғ, қ, ң, ө, ұ, ү, һ and і, while bold, script and bubble styles change only Latin letters and leave Kazakh letters as typed. The nickname generator's decoration tabs and previews are in Kazakh too. The same language switcher now also lists Ukrainian, so the three Ukrainian pages, which could not be reached from the home page before, are now one click away.

### 18 November 2026

Korean speakers can now find 40 more UltraTextGen collections written in Korean.

People chatting in Korean can copy emoticons and symbols from pages written for them instead of English ones. The new collections include 15 kaomoji pages, such as devil, dancing, sulking, saluting and butterfly faces, emoticon pages for themes such as gifts, weddings, school, travel, friendship and films, a page of funny emoji combos, and symbol pages for the hyphen, the backslash, accent marks and Twitter special characters. The funny emoji combos page holds the same 75 copy-ready items as the English page, with Korean names for all 40 combinations.

### 18 November 2026

The Spanish funny emoji and seasonal emoji pages now show their ready-made emoji combinations again.

On an emoji combos page, the ready-made combinations are the main thing people come to copy, but the Spanish versions of two pages had lost them. The Spanish funny emoji page showed 35 copy-ready items where the English page shows 75, and the Spanish seasonal emoji page showed 40 where the English page shows 72. Both Spanish pages now carry the full sets with Spanish names, above the single emoji, so Spanish speakers can copy a finished combination instead of building one by hand.

### 18 November 2026

The game name checker now follows Xbox's and Discord's own rules more closely, so fewer valid names are wrongly rejected.

The game name checker tells players whether a styled name will be accepted before they spend a rename. Before, it rejected every Xbox gamertag longer than 12 characters, including two of the Xbox page's own suggested names, although Xbox accepts up to 15 Latin letters, digits and spaces when the name is unique. The game name checker now accepts those with a note that the name must be unique, and still rejects a long name with non-Latin letters. Discord display names in Korean, Hindi, Chinese or accented Latin, such as 민준 or José, used to get a "may show boxes" warning, although Discord allows any script there. They now pass. Seven ready-made Stumble Guys names on the Spanish and Portuguese pages were longer than the game's 12-character limit and have been shortened to fit. On English pages, a rejected Roblox, PlayStation, Xbox, Minecraft or YouTube handle now says why, and the couple name generator no longer rates an empty frame as a safe name.

### 17 November 2026

Copy buttons across UltraTextGen now say "Copied" only when the text really reached the clipboard.

Before, the symbol chips on most decoration pages showed "Copied!" even when the browser refused the copy, so a visitor could paste and find nothing. The chips now confirm only after the copy succeeds and say it failed otherwise, in the page's own language, and holding down Enter copies once instead of over and over. On the many pages without a pop-up copy message, screen readers now announce when a copy succeeded or failed. Pasting more text than the main text box allows also no longer cuts an emoji in half at the end.

### 17 November 2026

Word searches and crosswords in Arabic and Hebrew now read in the right direction.

Before, the word search maker defined every direction from left to right, so on the easy and medium levels an Arabic or Hebrew word always ran backwards for its reader, which made easy as hard as the hardest level. The crossword maker printed every Across answer of an Arabic or Hebrew list backwards and numbered rows from the left. Now right-to-left words in the word search read forwards on every level, and an all Arabic or Hebrew crossword starts each Across answer at its numbered square on the right. A stretched Arabic stroke (tatweel) typed inside a word no longer becomes empty-looking squares in the word search, word scramble or crossword. Teachers of Arabic and Hebrew can now print puzzles that work the way their pupils read.

### 17 November 2026

The crossword maker can now give each child in a class set a different level of help.

Teachers can add a level after a child's name in the class list, as the word search and word scramble makers already allow. "Noah 1" gets a word bank and the first letter of every answer filled in, "Ava 2" gets the word bank even when the list has clues, and "Liam 3" or a name with no number gets the usual sheet. Every child still gets the same words in the same grid, and each answer key matches that child's level, so one class set can support pupils who need more help and those who need less.

### 14 November 2026

Korean speakers can now find two new UltraTextGen collections in Korean: bowing emoticons (꾸벅 이모티콘) and clapping emoticons (박수 이모티콘).

People thanking someone, apologising or cheering in a Korean chat can copy faces such as m(_ _)m or a row of 👏 from a page written for them, instead of an English page. The copy-ready items carry Korean wording such as "m(_ _)m 감사합니다" where the English page used English words, and the bowing page explains how to type the faces by hand. The two collections hold 28 and 23 items and are linked from the Korean library home page.

### 11 November 2026

The crossword maker now builds a puzzle when one answer in the list is too long for the grid.

Before, a single answer longer than the grid's 24 squares stopped the whole crossword, and the page told the teacher to choose words that share letters, which was not the problem. A social studies list that included "Declaration of Independence" produced no puzzle at all. The crossword maker now builds the puzzle from the answers that fit and names the one that did not under "No room in the grid for:", so teachers can shorten that answer or leave it out.

### 11 November 2026

The character counter's "Convert fancy text to plain" button now leaves real letters and symbols alone.

Before, the button changed letters that were never fancy text. In Russian, "хорошо" came back with a Latin x inside the word, the Spanish and Portuguese ordinals in "3º piso, nº 5" and "1ª" lost their raised marks, "Brand™" became "BrandTM", and a Navajo letter was changed. The character counter now converts only words that really contain styled letters, and its count of styled letters agrees with what the button changes, so Russian text reports none. Styled text such as small caps and bold still turns back into plain letters. The fix covers the English counter and its 17 translated versions.

### 10 November 2026

The section sign page now explains how the § character is used in Minecraft, in 17 languages.

Minecraft players who copy § to colour or format text in the game can now see on the section sign page how it behaves in Java Edition and in Bedrock Edition, side by side in one table, with a source for the details. The section sign page carries the table in English and in 16 translations, and the Minecraft symbol pages in English, Spanish, Indonesian and Korean point to it.

### 9 November 2026

Translated pages in nine languages now describe their tools correctly, and three Arabic pages no longer call the ankh's looped cross a swastika.

Several translated pages told readers the opposite of what the tool does. The Portuguese cursive page said to type "Joao" without the accent, the Italian and French pages said to drop accents, and the Turkish and Polish pages described their own letters wrongly, but the text styles keep accented letters. Those pages now say so, and 31 example cards in Portuguese, Italian, French, German and Turkish that copied text without its accents now copy exactly what they show. One Italian example had suggested "papa" for "papà", which means the Pope. Spanish and Portuguese name pages now include the decorative frames their text promised, the Spanish other-alphabets page now shows the Greek, Cyrillic, runic and katakana styles it describes, and the cursive signature studio's background buttons are no longer in English in six languages. In all, 22 pages in Spanish, Portuguese, French, Italian, German, Turkish, Polish, Korean and Traditional Chinese were corrected. Separately, three Arabic symbol pages used the Arabic word for a swastika for the crux ansata, and now name it as the looped cross the ankh page already uses.

### 9 November 2026

The French Seyès writing sheets now print a 2 cm check bar, so teachers can tell if the printer shrank the page.

Seyès ruling only matches a pupil's exercise book when it prints at actual size, and a printer's "fit to page" setting can shrink it without warning. The four French Seyès practice sheets, for writing models, letters to trace, names to trace and the cursive alphabet name sheet, now print a small bar in the footer that measures 2 cm at the right size. A teacher or parent can hold a ruler to it: if the bar is shorter, the sheet was scaled. The bar was measured at 20.02 mm in an exported A4 sheet, and the rest of the footer keeps its place on A4 and Letter paper.

### 9 November 2026

The printable worksheet makers no longer put a class list into shared links, and they read pasted word lists and choose paper size more reliably.

The worksheet pages say that typed names stay on the device, but a Copy link on the name tracing sheet used to carry every child's name in the link. Now no worksheet maker puts the class list into a shared link, the recent sheets strip does not store it, and the English pages offer a tick box, off by default, for teachers who want to share a class set on purpose. A single typed name and a spelling list still travel with the link. Other fixes for teachers and parents: a spreadsheet row of words pasted sideways now reads as a list on the spelling, word search and scramble makers, where it used to read as "1 words" and drop four of five words. The spelling worksheet says "1 word" and explains why a word was left out. A browser set to German, French, Spanish or another A4 language first now gets A4 paper even when English is a backup language. Downloaded files are named after the class or the word list, and the handwriting generator previews and prints the first word of a list carried over from another tool instead of a sample sentence.

### 8 November 2026

Several copy buttons that copied nothing, or copied the wrong text, now copy what they show.

The before and after emoji cards said "Copied ✓" but put nothing on the clipboard. The blank name buttons on the nickname symbols pages in English, Spanish, Indonesian and Turkish did nothing when clicked, and an invisible blank character cannot be selected by hand, so those buttons are the only way to copy one. Both now copy. When typed text looked like web code, such as `I &lt;3 you &amp; Tom`, the Text Decorator cards showed one thing and copied another on all 10 cards checked, and they now copy what they show. The strikethrough, underline and slash styles no longer start the second line of multi-line text with a stray mark. People copying names, bios and captions get exactly the text on screen.

### 8 November 2026

Three UltraTextGen tools no longer lose a visitor's work or freeze part way through.

The YouTube page froze the browser tab when someone typed a title and then pressed Video title or @Handle. It now responds normally. The Zalgo glitch text box used to drop the first letter typed over its sample, so "zalgo" came out as "algo", always in Safari's engine and in Chrome whenever the sample was selected. The first letter is now kept, including for Korean typed with an input method. The symbol library home pages used to forget a search and filter after a visitor opened a symbol and pressed Back: a search for "heart" in Emotions and Expressions showing 6 of 375 collections came back as all 375. The 20 library home pages now keep the search and filter until the tab is closed.

### 8 November 2026

More UltraTextGen controls now work with a keyboard and screen readers.

The "categories at a glance" cards on all 18 bio font pages could only be used with a mouse. They can now be reached with Tab and opened with Enter or Space. Screen readers now announce when text has been copied on the text generator pages, and on a phone the Preview button is read as "Preview" instead of just the eye emoji. The Zalgo glitch text Frequency and Amplitude sliders now have spoken names, and on the Japanese name seal printable page two tables that pushed the page wider than a phone screen now fit.

### 8 November 2026

Text typed into the UltraTextGen generators no longer appears in the browser's address bar.

The site says that what you type is not sent anywhere, but the main text generator copied typed text into the page address a moment after each pause, so a name such as "Jane Private" stayed in the address bar and was sent again on reload. The upside down, Zalgo, emoji and kaomoji tools did the same with their own settings. Typed text now stays only in the open tab, so reload and Back still bring it back, and it is gone when the tab is closed. Text goes into a link only when someone presses Share or Copy link, and a shared link still opens with its text filled in. Anyone typing their own name, a friend's name or a private message can use the tools without that text being kept in the page address.

### 8 November 2026

The text generator now shows styles that actually change Russian, Arabic, Japanese, Hindi, Korean and Thai text.

Most fancy fonts only exist for Latin letters. Before, on the Russian, Arabic, Japanese, Hindi, Korean and Thai home pages, typed text in that language came back unchanged on 9 of the 11 Popular cards, so the Copy buttons copied the visitor's own text back. When the text has no Latin letters, the text generator now puts the styles that frame, re-case or mark it first, and none of the 11 Popular cards is left unchanged. English text and mixed text are shown as before. A name or greeting that starts in Arabic or another right to left script, such as "مرحبا Luna", also now previews in the same word order it will have when pasted.

### 8 November 2026

The Discord symbols page and four translated bullet symbol pages now name the character each tile copies.

Before, several Discord symbol tiles were labelled with the name of a different character: ๑ was called a Thai letter when it is the Thai digit one, ໒ was called a Lao letter when it is the Lao digit two, and ◌ was called a combining ring instead of a dotted circle. On the Spanish, French, Portuguese and Arabic bullet symbol pages, the small triangle and the pointer had swapped labels. The labels now match the character, so people choosing a symbol by its name get the one they wanted.

### 7 November 2026

Styled text from the UltraTextGen generators now keeps accents, keycap numbers and underline or strikethrough marks intact in every one of the 114 text styles.

Before, the same word could style differently depending on how a keyboard typed it. "Café" typed with a separate accent mark came out differently in 67 of the 114 styles than the same word typed with a single accented letter. Keycap emoji such as 1️⃣ broke in 46 styles, and the circled M emoji Ⓜ️ was lowered to a plain letter in 6. The underline and strikethrough options put marks in the middle of emoji and accented letters in 107 styles, and added a second mark to text that already had one. Now accents give the same result however they were typed, keycap and circled M emoji pass through whole, and each character gets exactly one underline or strike mark. Ordinary text was compared before and after across 3,029 test inputs in all 114 styles, and only the line breaks in Upside Down Micro Text, which are now kept, changed. Anyone writing a bio, a username or a caption with emoji, accents or numbers gets text that looks the way it was typed.

### 7 November 2026

The character counter now judges a Bluesky post, a TikTok caption and a Pinterest pin description by the limit each one really uses.

Before, the counter measured most platforms in one way, so a family emoji cost 7 of a Bluesky post's 300 characters and a bold TikTok caption was counted at half its true size. A Pinterest pin description was checked against 500 characters when Pinterest allows 800. The counter now counts each platform the way that platform does, shows Bluesky's second limit in bytes beside the character count, and warns when 300 stacked Zalgo letters would be refused. Creators and social media users who write long, styled or emoji heavy text get a warning only when the platform would actually reject it.

### 7 November 2026

The small caps, subscript and superscript pages no longer start with sample text in the box, and the classified text page keeps its results and questions in the right place.

Before, the three pages loaded a demo word such as "H2O" in the input, so a visitor's first keystrokes were added to text they had to delete first. The boxes now start empty and show the sample in the result cards until you type. On the classified text page, a layout fault made the results and the questions below them sit inside a block about 4,300 pixels tall on a phone, and that is fixed. The overview table on the style generators page now links each of its 17 rows straight to that generator, which used to sit about three screens further down.

### 1 November 2026

The word search, word scramble, spelling and crossword makers now offer ready made word lists, and the spelling worksheet can set a different practice level for each child.

Teachers and parents can open "Start from a ready word list" and choose a set with one tap instead of typing it: the Dolch sight words from pre-primer to second grade, the first 100 Fry words, days of the week, months of the year, number words from one to twenty, and word families such as the -at and -op words. Long lists are split into parts that fit each maker. The crossword offers only the lists whose every word fits its grid. On the spelling worksheet, writing a level after a child's name, such as "Noah 3", prints that child's Trace, write, remember page at that level in a class set. The name labels page also has a Classroom size of 2.625 by 1 inch that opens the class list, and the sheets per page choice now shows before a list is typed.

### 1 November 2026

Share buttons now say what they do, and the upside down text generator can finally be shared.

Before, in browsers that cannot open a share menu, the Share button copied the link but only said "Share" afterwards, and the image button saved a picture while its label promised a share. The buttons now read "Copy link" or a download label from the start, in the page's own language where the page has a translation. The upside down text page used to have only a Copy button. It now has Share and Share as image beside it, and the shared link opens the same result for the person who receives it. A click on the Telegram or VK share links on the Russian pages no longer starts a second share at the same time.

### 1 November 2026

The word search maker places more of a teacher's words, stops repeating them by accident, and prints in large type on request.

Before, a puzzle could leave out a word that would have fitted, and the random filler letters could spell a listed word a second time, so a child found two answers where the key showed one. The maker now tries again before dropping a word, and when a word still cannot fit it says how long the longest word the grid can hold is. In a test of 300 grids built from short words, 206 had a repeated word in the filler before and none do now. Teachers can also choose the grid size, switch on Large print for bigger, bolder letters and a larger word list, and try a new layout. A shared word search link no longer carries the class list, so a teacher can share a puzzle without sharing children's names.

### 1 November 2026

All 20 event pages, such as Christmas, Ramadan and Mother's Day, now offer ready made designs, a couple line and links to the right tool, and the events hub is easier to browse.

People making a greeting, a caption or a name for an occasion can pick a design, make it stronger or softer, ask for another one, and add a second name for a couple. Each page links on to the printable or text tool that fits the occasion, with the typed words carried across. On phones the result now appears before the extra options. The events hub can now be browsed by date, by kind of occasion and by what you want to make, and it now links the Spanish and Indonesian event pages, which it did not link before. On the Chinese New Year, Eid and Ramadan pages, the input and designs no longer jump down about 46 pixels when the date appears.

### 1 November 2026

Arabic, Hindi, Chinese and Thai text now stays whole in the two spaced Elegant text styles.

Before, these styles put a space after every character, so Arabic typed on the Eid and Ramadan pages came out as separate letters instead of joined writing. Words in Arabic, Devanagari, Han and Thai now keep their letters together, while Latin text is spaced as before. Anyone writing a greeting or a name in these languages gets text that reads correctly. Output for ordinary Latin text was checked to be unchanged across all 114 text styles.

## October 2026

### 31 October 2026

The number tracing worksheets page is a new printable for learning to write the numbers 0 to 9.

Parents and teachers can print one number per page with numbered start dots and arrows showing how to form it, all ten numbers on one ruled or outline sheet, or ready sets for 1 to 10 and 11 to 20 with one number per row. Before, number practice sat inside the letter tracing page, which parents looking for numbers could easily miss.

### 31 October 2026

The ASCII art generator and the image to ASCII converter are easier to use, and the banner can now be shared directly.

On the ASCII art generator, the text box used to sit about 1,000 pixels down on a computer and about 1,400 pixels down on a phone, below an introduction and a long paragraph. It now comes right after a two sentence introduction. The banner can hold up to four lines, shows its width, and offers Smaller and Larger buttons. It also has Copy for Discord and Copy for Reddit buttons, so a banner pastes as a code block that keeps its shape. An empty banner now says so instead of copying nothing. The image to ASCII converter can now save its result as a PNG picture at normal or double size. Screen reader labels, text contrast and button size were also improved on the three ASCII tool pages.

### 29 October 2026

The spelling worksheet generator can now add a word search and a word scramble to the weekly packet, and every word tool remembers the list.

Teachers who typed a spelling list used to open the word search empty and type it again, then do the same for the scramble and crossword. On the English pages, a "Same list, another activity" row now carries the list to the other word tools and the handwriting generator, and each tool remembers its list for next time. In a class set, each child's puzzle is built from their name, so three children get three different grids. Page numbers such as "Page 2 of 6" now print on multi page spelling sheets. Words left out past the 20 word limit are now named instead of dropped silently, and a numbered or spreadsheet style list reads the same on spelling as on the puzzles.

### 29 October 2026

The handwriting worksheet generator now offers a Cursive choice beside Print.

Teachers and parents can turn this week's words or a sentence into joined cursive tracing, where each letter follows the connected line of the whole word. Print stays the default, so existing sheets look the same. The stroke direction arrows are switched off for cursive, as the print arrows would not match the joined letters.

### 29 October 2026

The name labels page now prints a fold-over desk name plate.

Teachers can choose the Desk name plate preset and print two plates per page on US Letter or A4. Each plate has a dashed fold line, with the name upright on the front and turned upside down on the back, so the folded plate reads the right way up from both sides. A list of names prints one plate for each name. A warning appears if a long name would print too small.

### 28 October 2026

Title Case on the case converter now follows each language's own rules on seven pages.

Before, every page used the English list of small words, so a German-style phrase came out with its small words capitalised. Title Case now keeps each language's own articles, conjunctions and prepositions in lowercase on the Spanish, Indonesian, Italian, Polish, Portuguese, Turkish and Traditional Chinese pages. For example, Polish "kot i pies na dachu" becomes "Kot i Pies na Dachu", Spanish "el señor de los anillos" becomes "El Señor de los Anillos", and Turkish "suç ve ceza" becomes "Suç ve Ceza". English text on those pages still follows English rules, and the Italian and Chinese pages now capitalise the English pronoun I, as their FAQ already said.

### 28 October 2026

The Chinese New Year page now shows the right date for 2027 and 2030.

Before, the "next date" line was a day late in two of the next seven years: it showed Sunday 7 February 2027 instead of Saturday 6 February, and 2 February 2030 instead of 3 February. The page now carries the published Spring Festival dates for 2026 to 2032, so anyone planning a greeting or a celebration sees the correct day.

### 28 October 2026

The sports emoji pages now include 28 man and woman athlete emoji.

People looking for a woman cyclist, a man swimmer or a woman golfer used to find only the gender neutral emoji. The English, Spanish and French sports emoji pages now list the man and woman version of each person sport emoji next to it, and the ball, racket and stick, and water and winter sections let people choose a skin tone once for every matching emoji.

### 28 October 2026

192 missing links between related symbol collections were added on 137 pages in other languages.

Readers on translated library pages used to find that a collection linked to a related one in English but not in their language, even when the related page existed. Each new link points to a page in the same language. The number of pages still missing such links across the site fell from 368 to 176.

### 28 October 2026

Wrong claims about fonts, usernames and printing were corrected on more than 150 pages.

The emoji combo pages said the bio generator offers 88 Unicode fonts, when it offers 13. 87 of those 96 pages now name the families it really offers: bold, cursive, gothic and bubble. Danish, Finnish, Norwegian and Thai pages with the same stale count were updated, and the English homepage social card now says 90+ fonts, as the page does. Fourteen library collection pages no longer say symbols work in Instagram, TikTok, Discord or X usernames, because usernames accept only letters, numbers, periods and underscores while display names take the symbols. The 26 block letter pages and 26 calligraphy letter pages now describe what the page really does: a downloaded block letter is one US Letter page, and the Print size control gives 4 or 16 to a page. Translation fixes also corrected wrong symbol names, inconsistent formal and informal address, Brazilian Portuguese pages that mixed in European wording, and accents missing from Italian page text.

### 27 October 2026

Several printable tools were repaired in Indonesian, Spanish, Turkish, German and English.

The Indonesian bubble letter and calligraphy pages promised a name field but showed no tool at all. The field, live preview and PDF and PNG download buttons now appear. The Spanish word scramble printed its title and instructions in English and showed English sample words, and the Spanish word search threw an error with more than 40 words and never listed the missing ones. Both now work in Spanish, and the scramble page states its real limit of 30 words. The Turkish vowel chip printed only five vowels and left out İ, Ö and Ü. It now prints all eight, so the vowel PDF is eight pages instead of five. A word search with one word no longer says "Find all 1 words". Monogram downloads with accented initials such as ÄÖÜ now save as a proper PDF or PNG file instead of a file named "download" with no ending.

### 27 October 2026

The hiragana and katakana charts now have a Download PDF button.

Learners could previously print the chart or save a picture, even though the page described a PDF. The button now saves the chart as an A4 or US Letter file, chosen by region or by the paper size the visitor picked before, for printing or study away from the screen. Chart pages in languages without a label for it do not show the button.

### 27 October 2026

Japanese name stickers and Italian laundry care symbols are new pages in their own languages, and Brazilian Portuguese school labels are back.

The Japanese お名前シール page makes name labels for nursery and kindergarten items such as crayons, cups, lunch boxes and notebooks, with hiragana example names and Japanese fonts for kana and kanji. Names follow Japanese order, family name first, and the page says plainly that paper labels do not suit washable fabric. The Italian "simboli lavaggio" page explains washing, bleaching, drying and dry cleaning symbols in everyday Italian. The Brazilian Portuguese school labels page was missing from the site between 7 and 25 October because of a publishing mistake, and is available again, built on the improved name labels page.

### 24 October 2026

The character counter's "Remove emoji" and "remove hidden characters" buttons now handle whole emoji correctly.

Before, "remove hidden characters" broke most emoji that are built from several parts. Of the 1,614 joined emoji in Unicode's official list, 1,391 were split apart, including the rainbow flag, the heart on fire and emoji with a skin tone. None are split now. "Remove emoji" used to leave pieces behind: country flags kept their two letter marks, number keycaps kept the digit, and people with a skin tone left an invisible joiner. Across the 5,244 emoji in the official list it left something behind on 2,531. It now removes all of them. People checking a post against a character limit, or cleaning text before pasting it, get a count that matches what they see.

### 24 October 2026

Five symbol collections are now complete, and a skin tone picker was added to three emoji pages.

Anyone copying symbols for frames, braille, dice games or numbers used to find only part of the set. The braille page now shows all 256 cells, up from 32, and the box drawing page all 160 characters, up from 69, so heavy and double frames can be closed at every corner. The dominoes page shows all 150 tiles, up from 22. The playing cards page has the full 52 card deck and reaches 82 of 82 symbols, up from 11. The number page adds the larger Roman numerals, so 50, 100, 500 and 1000 can be written, and all 13 keycap emoji, up from 6. The Android note on the playing cards page says plainly that most Android phones show an empty box for the 23 tarot cards, while the copied character is still correct. Twenty arrow pages gained 40 more arrows that Android phones can display, such as long arrows, circular arrows and bent arrows. The hand symbols, thumbs up and body language emoji pages now let people choose a skin tone once and copy every matching emoji in that tone. Translated pages use their own language for names and labels.

### 24 October 2026

The ASCII table now lists all the letters it promises, and 40 symbol pages had wrong or misleading details corrected.

The ASCII table page said it covered printable characters 33 to 126, but it listed only 14 of the 52 letters. The 38 missing rows were added in English, Spanish, French, Korean, Thai, Turkish and Vietnamese. Other repairs help people who copy symbols to be sure they have the right one. Several characters in the Portuguese goth, Y2K, Islamic, music and Twitter symbol pages had the wrong name. The football card page no longer calls an orange card a second yellow. The World Cup emoji pages now speak about the tournament in the past tense, as it ended on 19 July. Spanish pages no longer claim to list every emoji or to look identical on Android and iPhone. A few translated pages had a frequently asked question that did not match the visible answer, and those now agree.

### 24 October 2026

The Ultra Cherokee text style no longer produces an empty box for the letter K.

Before, typing a K or k in the Ultra Cherokee style copied a character that does not exist in Unicode, so it showed as a box on every device. The letter now stays as a plain K, as Q and X already do in that style. The stylish name page also had a sample with the wrong double-struck N, and it now matches what the generator produces. All 114 text styles were checked across the full alphabet, and Ultra Cherokee was the only one that changed.

### 20 October 2026

About 700 symbol pages now include a table showing how to type the symbol, and 263 pages show their questions above the footer.

People who land on a symbol page in one of 21 languages can now see its Unicode code point and the typing shortcuts in a table, so they can type the symbol by hand when copying does not work. Every row is worked out from the symbol's own code. Six Spanish, Korean and Russian symbol pages also gained verified typing instructions. A wrong claim about superscript characters was corrected on 11 pages.

### 18 October 2026

The French Fortnite name page now checks whether Fortnite will accept a name.

French players who type a name on the Fortnite username page now see "Passe dans Fortnite" for an accepted name. A name that is too short or too long, or that uses symbols Fortnite may reject, gets a warning with the reason, in French. The page already offered the same check in English and on the French Free Fire and Stumble Guys pages. A duplicate copy of the check that briefly loaded twice was removed the same day, so each name is checked once.

### 16 October 2026

The bulletin board letters maker is a new printable tool that turns a letter, number or word into letters of a chosen height, split across several sheets.

Teachers, parents and anyone decorating a classroom or party can type a word, choose how tall the finished letters should be in inches or centimetres, and download a PDF. Each letter is divided across US Letter or A4 pages with cut lines, line-up lines and a sheet map, so the pieces join into one large letter. A one inch check bar on the printout shows whether the sheet printed at true size. Block, bubble and stencil styles are available, as outline or filled, and the assembled letters can also be saved as a picture.

### 16 October 2026

The name tracing, name puzzle, monogram and name label tools now carry one typed name from sheet to sheet, in ten languages.

Teachers and parents who typed a child's name on one printable can follow a link to another name sheet with the name already filled in. Before, this link existed only in English and did not reach the monogram or name label tools. It now appears in English, German, Spanish, French, Indonesian, Italian, Dutch, Polish, Portuguese and Turkish, and each language links only to its own name sheets. The monogram tool places the first name on the left, the last name in the centre and any middle name on the right. The link does not send the typed name to the site's analytics.

### 16 October 2026

The tracing worksheets and word puzzle makers now handle accents, the German ß and non-Latin scripts correctly.

Before, a word such as "Straße" printed on the dotted tracing rows with five clean dotted letters and a dense double ring of dots around the ß. Every German name or word with ß now traces like its neighbouring letters. The "First Letter Capital" choice on the eight letter tracing pages used to print "Emma" as E M M A, the same as capitals. It now prints E m m a, keeps the Dutch IJ together and no longer turns "jürgen" into "JüRgen". The word search, crossword and word scramble makers used to drop vowel marks, so Hindi "किताब" printed as three bare consonants and Thai and Arabic words lost their marks. Each square now holds a whole letter with its marks. Pasted lists such as "1. Apple - a red fruit" now give APPLE, and on the crossword the definition becomes the clue.

### 16 October 2026

The copy buttons and the page header now keep working in browsers that block site data or limit copying.

Before, a browser that blocked site data stopped the header from loading on every page, so the dark mode switch, the compact phone header and the site search were all missing. The generator copy buttons also failed in some in-app browsers that refuse the standard copy method, which is the main job of the site. They now fall back to a second copy method, and the library collection Copy button says "Copied" only when text was really copied, and reports a failure when it was not. This helps anyone opening UltraTextGen from inside another app or with strict privacy settings.

### 16 October 2026

The superscript and subscript generators now raise and lower the plus, minus, equals and bracket signs along with the digits.

Before, a chemical formula such as Ca2+ came out with a raised 2 and a full size plus sign beside it. Students and teachers writing formulas, ions or powers now get a plus sign that matches. Of the 114 styles checked, only these two changed.

### 16 October 2026

The character counter now keeps the invisible marks that are part of the writing in Persian, Arabic, Hebrew and Indic text.

The "remove hidden characters" button used to delete every zero-width non-joiner, which breaks Persian words such as "می‌خواهم" and Indic half-forms, and it removed the left-to-right and right-to-left marks that keep numbers and punctuation in order in Arabic and Hebrew. These marks are now kept where the language needs them. In Latin text they are still removed, so hidden characters pasted into English text are still found and cleaned. A note on the page also says how the Words count treats an emoji.

### 16 October 2026

The style cards on the generator pages no longer say "Safe anywhere" about text they did not change, and the device warning now appears when a symbol is missing.

Before, typing Bengali or Tamil text into a Latin style returned the text as typed, yet every such card still said "Safe anywhere". On the homepage with the Bengali text "বাংলা লেখা", 9 of 11 cards were unchanged and all 9 carried the label. Now those 9 show no label, and the 2 cards that styled the text keep theirs. Separately, the "May not show on your device" notice could never appear, because the check treated a missing symbol as a working one. In testing, the Tibetan and Yi cards now show the notice on a browser without those fonts, and no card shows it on a browser with full fonts. Some devices draw a different empty box for each character, and the check cannot catch those.

### 13 October 2026

Six Russian pages now offer Telegram and VK share buttons.

Russian speakers sharing styled text or symbols can send it straight to Telegram or VK from the page, instead of copying it and opening the app by hand.

### 12 October 2026

The Discord pages and bio font pages now give Discord's current About Me limit of 300 characters, up from 190.

Discord raised the limit on 25 September 2026, and UltraTextGen still showed the old figure for about two weeks. The live character counter, the Discord page, the Discord bio font page, the allowed characters answer and the translated pages now use 300, so a bio is no longer cut short or flagged as too long when it fits. The page about Discord display name styles also names the four new name fonts and two new name effects from the same update.

### 12 October 2026

The French Seyès ruled writing sheets now print at the standard ruling size.

French teachers and parents printing a Seyès practice sheet used to get lines about twice the proper spacing: 16.2 mm between the heavy lines on A4, instead of the standard 8 mm, and 4.06 mm between the lighter lines, instead of 2 mm. The ruling now prints at 8 mm and 2 mm in the PDF, the picture download, the browser print and the preview, on A4 and Letter in portrait and landscape.

### 12 October 2026

The class set worksheets now have a Clear names button, and the English text generators warn when text is in a script they style only in part.

Teachers who typed a class list used to have no way to remove it, because the list is remembered on the device. The English class set sheets now have a Clear names button, which helps on a shared or school computer. Text typed in Cyrillic, Arabic, Thai, Hebrew, Devanagari or Chinese, Japanese and Korean comes back in its own shape from about half of the styles and with extra spacing or marks from the rest. The English generator now says so once, and says what still works.

### 10 October 2026

The AI writing footprint checker is a new tool that shows writers which phrases in their English text tend to read as AI-sounding, and lets them decide what to change.

Students, writers and anyone editing a draft can paste text and see the matching wording highlighted in place, each with a short explanation and a cautious suggested edit. The check runs in the browser, so the text is not sent anywhere. The tool gives no score and does not claim to say who wrote a piece. It points at patterns, and the writer chooses what to keep.

### 9 October 2026

The kaomoji pages now cover far more feelings, actions, animals and themes, and are easier to find and use, including in 16 languages.

Kaomoji are text faces such as (✧ω✧). People looking for a nervous, dizzy, smug, dancing, fox or Halloween kaomoji now have a page for each of 31 new topics, and the library has a Kaomoji filter so these faces are no longer buried under single symbols. The kaomoji hub has a browse-by-mood index. The kaomoji generator offers 16 ready-made faces in two tidy rows (four columns on a phone) and can open on a chosen mood from a link, so a page about sad kaomoji sends you to the generator already set to sad. Kaomoji sections were added to 12 existing emoji pages, and 49 translated pages in 16 languages carry the same faces with labels in their own language.

### 9 October 2026

The image to ASCII art converter is a new tool that turns a photo or picture into ASCII art in the browser.

Creators and Discord or Reddit users can drop in, paste or pick an image, choose a character set (standard, detailed, blocks or braille dots), and adjust width, brightness and contrast. They can copy the result ready for Discord or Reddit or download it as a text file. A live counter shows how close the art is to Discord's 2,000-character message limit, and one button shrinks it to fit a single message.

### 9 October 2026

The letters to numbers converter is a new tool for turning text into A1Z26 numbers and back again.

Puzzle makers, students and anyone solving a letter-number cipher can convert in either direction, start counting at 0 or 1, pick the separator and keep or drop punctuation. The page includes an A to Z chart and answers to common questions.

### 9 October 2026

Printing from the browser on the printable pages is now clearer and more reliable, and several sheets print as they should.

On the monogram, cross-stitch and label pages, pressing Ctrl+P used to print the whole website. It now prints only the page content with a line that points to the Download PDF button. That note links back to the button and shows the page address, so a printed sheet can still be found again. The A to Z practice sheet on the cursive, calligraphy and gothic pages now prints on one page in eight languages. Before, it ran to two pages, or three on the Polish and French A4 sheets, with the QR code alone on the last one. The Spray style on the 11 graffiti pages no longer collapses into a few lines in the preview. The letter picker on the printable pages now holds its space while it loads, so the page stops shifting as it appears.

### 9 October 2026

The "Show stroke direction" switch on the letter tracing worksheets now does what it says, and the guide is easier to read.

Teachers and parents who turned it on for a single letter or an A to Z sheet used to get the same printout with or without it on the eight letter-tracing pages. It now adds the numbered start dots and arrows to those sheets. The guide was redrawn as a thin line with small numbered dots instead of a thick band with large badges, so the letter underneath stays clear. Routes on 31 letters and numbers that sat off the letter's centre were redrawn.

### 8 October 2026

The case converter and several text tools now handle text the way people expect.

Text typed with Caps Lock on, such as "HELLO WORLD", used to come back unchanged from Title Case, Sentence case and Capitalized case. It now converts. The upside down and reverse text styles used to flip the order of emoji parts, so the French flag 🇫🇷 became 🇷🇫 and family emoji came out scrambled, on 11 styles across 27 pages. They now reverse whole characters. The trim-to-fit tool no longer cuts an emoji in half, the SMS-safe option now removes accents on the pages in nine languages where it did nothing, and the word counter no longer counts a sentence in Thai, Japanese or Chinese as one word.

### 8 October 2026

The letter tracing worksheet maker now also makes number tracing sheets.

Parents and teachers who typed 1 2 3 used to get demo letters back. The page now traces the numbers, with start dots and arrows, and keeps a number such as 10 together. A new answer on the page covers printing number tracing worksheets, and the seven translated letter tracing pages carry the same note.

### 8 October 2026

The handwriting worksheet generator now offers the days of the week and the months of the year as one-click word sets.

Teachers and parents can fill a whole practice sheet in one click, with a tracing row for every word and a blank line for each day. The sets are written in the page's own language across the English page and six translated pages. PDF, PNG and every level print the full set.

### 7 October 2026

The name label sheet maker is a new printable tool, in English and Indonesian, for labeling school and daycare items.

Teachers, parents and daycare staff can type a name or paste a class list, subjects or a run of dates, and download a PDF laid out for common label sheets (Avery 5160, 5167 and 5163, and L7160, L7651 and L7163) or plain paper with cut lines. A daycare can print one label for each day. The PDF opens at actual size so the labels line up with the sheet, and a test page helps check the alignment before printing a full set.

### 7 October 2026

The Ukrainian site is now live with a font generator, invisible text and a nickname generator.

Ukrainian speakers can style their text, copy invisible text and get nickname ideas in Ukrainian. The nickname generator checks names for Standoff 2, PUBG Mobile, Free Fire, Roblox and Discord. The pages say plainly that most font styles change only Latin letters and digits, and that the strikethrough, underline and overline styles work on every Ukrainian letter.

### 7 October 2026

Korean speakers learning Japanese can now use hiragana and katakana charts written for them.

Both charts give a Hangul reading for each kana and mark the sounds Korean has no letter for as approximate. There is a write-in practice sheet. The chart starts on the first phone screen, and the English chart now prints on two A4 pages instead of five.

### 7 October 2026

Symbols that exist as both a plain text character and a colour emoji now copy the look shown on the tile.

About 120 characters, including ♥, ☀, ↗ and ☠, used to copy as the bare character, so the paste could come out in the other look. The copy now carries the look you chose, and a message offers the other version in one tap, in all 30 languages. A device that cannot tell the two looks apart copies exactly as before.

### 7 October 2026

The monogram maker and cross-stitch chart maker now handle more of what people type.

Three wide initials such as WWW used to run past the edge and get clipped in the preview, PNG and PDF. They now shrink to fit. In the cross-stitch maker, an accented letter such as the E in CAFÉ used to become a blank gap and be left out of the stitch count. It is now stitched as its base letter, Ñ keeps its tilde, and a note under the chart lists any substitution. On 9 October the monogram export also stopped adding a QR code and site link to a personal design.

### 6 October 2026

The Zalgo glitch text pages no longer jump while they load.

The output and controls used to appear after the page showed, pushing everything below them down by up to 3,000 pixels. On phones, the page-jump score was as high as 0.79 and is now at most 0.055 across six languages and 11 screen widths. This helps people on slow connections tap the right button.

### 6 October 2026

Printable worksheets now keep accents in downloaded file names and no longer cut off French and Indonesian cursive letters.

A file made for José is now named jose, and Begoña becomes begona, instead of losing the letter ("bego-a"). The single-letter cursive sheets on the French and Indonesian pages showed capital tops and joined lowercase letters clipped in the preview and in the PDF. They now print whole.

### 5 October 2026

Printable worksheets are now available in more languages and styles, including Dutch letter tracing and Turkish bubble letters.

The dot-to-dot name worksheet now has pages in nine languages (German, Spanish, French, Indonesian, Italian, Dutch, Polish, Portuguese and Turkish). Graffiti letters, name puzzles and name tracing were added in Italian, Dutch, Polish, Portuguese and Turkish. Dutch teachers get a letter tracing page, and Turkish families get bubble letters with the full 29-letter Turkish alphabet. On the Turkish graffiti sheet, the Ğ and İ now print with their marks intact.

### 4 October 2026

Symbol library pages now copy, save and display symbols the way people expect, after a round of repairs to problems that had been failing without any warning.

When you copy a symbol, the confirmation now shows the symbol you copied, in your own language. Before, some pages showed a label such as "Disalin: Salin ♡", and 11 translated homepages confirmed in English. A tap on the corner of a symbol tile now copies it instead of saving it by accident. In dark mode, plain black symbols were nearly invisible on the dark cards and are now readable. The style tabs on font family pages work again: before, most of them emptied the results. Four Spanish pages that showed no results at all now work, and 44 Thai symbol and Traditional Chinese pages that loaded at desktop width on phones now fit the screen.

### 4 October 2026

The printable worksheets and text tools now keep every letter you type, and say so when something does not fit, instead of quietly dropping it.

Parents and teachers printing names such as Jürgen, Begoña or Łucja get a normal tracing sheet. Before, one accented letter turned the whole word into dots. Cursive practice sheets now print in the cursive lettering you see on screen, on one page instead of two. The word search maker now lists any words that did not fit: before, pasting 49 names printed "Find all 40 words" and nobody was told that 9 were missing. The handwriting generator now takes up to 50 characters, with a visible counter, so a full pangram no longer ends in "lazy do". The ASCII banner maker keeps accented names readable: "café" used to come out as "CAF".

### 3 October 2026

Korean speakers can now use nine more UltraTextGen tools and guides in Korean: the strikethrough, underline, case converter, superscript and subscript generators, glitch text, tattoo lettering, group chat name ideas, and a guide to adding line breaks in an Instagram bio.

People writing in Korean can style text, name a group chat or tidy their profile without switching to an English page. The Korean site's footer links for strikethrough text and tattoo fonts now open these Korean pages instead of the English ones.

### 3 October 2026

Symbol and printable pages now copy the right characters and give correct facts, after a review of pages that had drifted out of date.

The Ohm sign tile now copies the real Ohm sign, not the Greek capital Omega, a different character that only looks the same. Cursive word cards in Spanish, Finnish, Norwegian and Turkish now keep their accents when copied, so "cumpleaños" no longer pastes as "cumpleanos". Keyboard instructions on translated pages now name the keys on that country's keyboard instead of a translated US layout, and dates and character names that had gone stale were corrected.

### 3 October 2026

The emoji meanings guide is now available in French and Italian, so people in those languages can check what an emoji means before sending it and copy it from the same page.

### 2 October 2026

The search box at the top of UltraTextGen now suggests pages as you type, on every page that shows it.

A visitor on a symbol, guide or printable page can type "heart" or "cursive" and jump straight to the right page, with the keyboard or a tap. Before, the box was on every page but did nothing on library, symbol, guide, answers and printables pages, and even on the homepage pressing Enter did nothing. Translated pages show results in their own language first.

### 2 October 2026

Symbol collection pages now let you pick exactly the symbols you want and share them as one image.

Tap any symbols, from any section of the page, and UltraTextGen builds an image of just those, up to 50, ready to share to a chat or save. Before, the image button drew every symbol in a section, so someone who wanted one heart got forty. Named sets, such as the flags of one region, can be added in one tap. Some sets, such as kaomoji and text art, cannot be turned into an image yet, and the page says so. On phones, the selection buttons now sit clear of the ad at the bottom of the screen, so a tap is less likely to land on it.

### 2 October 2026

The new spelling worksheet generator turns a weekly spelling list into ready to print practice in one go.

A teacher or parent types up to 20 words and gets five kinds of practice sheet in one PDF: trace and write from memory; look, say, cover, write, check; missing letters; ABC order; and word shapes, with an optional answer page. In class list mode, every child's sheets carry their name and put the words in a different order.

### 1 October 2026

The Zalgo glitch text generator is faster to use and gives creators and gamers more control over how their glitch text looks.

The styled text now appears right under the box you type in, so copying takes two steps instead of four. You can set how much glitch goes above, through and below the letters, see whether the result fits on Discord, X or Instagram, and share a link that recreates the exact same text. Stacks can now be much taller: up to 300 marks a letter in Extreme, up from 100, and up to 1,000 in Thai Cascade, up from 150. A new animated GIF option, clearly labelled, lets you download or share the effect as an animated image. Emoji and flags in your text now stay intact.

---

## September 2026

### 27 September 2026

Link previews for translated UltraTextGen pages now appear in the same language as the page being shared.

When someone shares a French symbol page in a group chat or posts a Thai page on social media, the preview image now shows the page's own section name and sample words, instead of English labels such as "SYMBOLS", "Bold", "small" or "TEXT". People receiving the link can see what the page offers, and in which language, before they open it.

The update covers 3,620 preview images. It also gave 31 translated pages that had been showing an English preview image a preview of their own.

### 27 September 2026

Symbol collection pages now show kaomoji faces, emoji combinations, gaming names and other items made of several characters in cards sized to fit them.

On a phone, a kaomoji face or a decorated gamer name can now be read in one piece before you copy it, and collection pages no longer slide sideways as you scroll. Before, these items were squeezed into square tiles built for a single symbol. Of the 8,695 multi-character items on the site, 4,768 overflowed their tile or broke in the middle, and the copy format buttons above collections made most pages scroll sideways on phones.

### 26 September 2026

The letter printing controls on printable alphabet pages now print exactly the letters and size you choose.

A teacher can pick all letters, just the vowels, or a range such as A to E, choose a size shown as a small picture, and see how many pages the job will use before pressing one print button. Before, the controls often ignored the selection: asking for vowels at four per page printed all 36 letters and numbers, so a quick vowel sheet turned into a nine page print run. Tiled sheets also no longer cut the accents off Turkish letters such as Ğ and İ.

### 26 September 2026

Printable worksheets are now available in Turkish and Dutch, with every button and setting translated, so parents and teachers in those languages can prepare letter and name practice without working through an English interface.

The name puzzle maker also arrived in Spanish, French and German, and more sheets were added in Italian and Indonesian. Over September, 35 new translated printable pages were added across nine languages.

### 26 September 2026

The name checker and gaming name guides now follow each game's and app's own published rules, re-checked against their help pages, so gamers get a more reliable answer before they spend a rename.

- Xbox players can now check gamertags written in any of the 13 alphabets Microsoft allows. Before, every non-Latin gamertag was wrongly rejected.
- Mobile Legends names are checked against the correct 20 character limit instead of 16, so valid longer names are no longer turned away.
- Rename prices, cooldowns and limits for Clash of Clans, Valorant, Fortnite, Roblox, Minecraft, Instagram and Steam were corrected.

Pages about the new Unicode 18.0 symbols and emoji, such as the UAE dirham sign, were also updated in every language to say the characters are final, now that the standard was published on 16 September.

### 23 September 2026

Printable worksheets now print at their true size and fit the paper, so what a parent or teacher sees on screen is what comes out of the printer.

- In the seven level handwriting set, five of the seven sheets had been quietly shrunk to about 86% of their size, making the letters smaller than intended for young writers. All seven now print full size.
- On 20 name worksheet pages, the QR code and web address at the bottom were cut off the PDF. They now fit, so the printed sheet still leads back to the tool.
- The print dialog no longer adds an extra page holding only a footer, which used up a sheet of paper for nothing.
- Dotted tracing rows no longer print doubled dots, and the number 1 on dot-to-dot sheets sits on its dot again.

### 23 September 2026

Children practising their own name now have dedicated name pages for bubble letters, graffiti, cursive and calligraphy. Each page's controls are built around typing a name rather than choosing from the whole alphabet, so a parent can go straight from a child's name to a printable sheet.

The sight word tracing worksheet also lets teachers pick words from the full Dolch and Fry lists instead of typing each one, which makes preparing a word list for a reading stage quicker and avoids typing mistakes.

### 23 September 2026

The letter tracing worksheet, with sheets for every letter and number, is now available in German, Spanish, French, Italian, Polish and Portuguese, following the English page released on 13 September. Parents and teachers in those languages can print single letter practice from a page written in their own language.

### 22 September 2026

Teachers can now turn a spelling or vocabulary list into a printable word search, crossword or word scramble by pasting the list once, instead of building each puzzle by hand.

With the class list turned on, every child receives a different puzzle built from the same words, so neighbours cannot copy each other's answers. Each maker also has difficulty levels, so one word list can be pitched at different ages.

### 20 September 2026

Cursive and calligraphy letter worksheets can now actually be traced, on the kind of lines children use at school.

Each letter is now drawn in a real joined handwriting style as an outline to write inside. Before, 69 cursive and calligraphy pages drew their letters as solid ink in whatever font the device happened to have, which could be read but not traced. French sheets now use the Seyès school ruling and German sheets use German school lines, instead of a US style three line rule for everyone, so practice at home matches the lines children see in class.

### 20 September 2026

Tracing worksheets were rebuilt so they teach letter formation the way children are taught to write. For parents and teachers, a tracing sheet now reinforces the right pencil movement instead of an inaccurate one.

- Tracing dots run down the middle of each stroke, the way a pencil moves, instead of around the outside of the letter
- Guide lines match where letters really reach, so small letters no longer overshoot the middle line
- Stroke order numbers can be read on every letter; on A, B, D, P and R the second number used to cover the first
- Words and names start at the left of the line, as children are taught to write

The rebuild followed a detailed check of the sheets that found 17 problems.

### 19 September 2026

The handwriting and display fonts on UltraTextGen's worksheets and style pages now load for everyone, so a parent printing a cursive alphabet gets cursive letters rather than an ordinary system font.

Before, 17 of the 24 font families the site asks for were never delivered because of a hosting setting, so pages such as the cursive alphabet showed plain system letters. The fonts are now served by the site itself, and Vietnamese names such as "Nguyễn" stay in one consistent typeface.

### 19 September 2026

Teachers preparing printable worksheets for a whole class can now set things up once instead of repeating the same steps for every tool and every child.

- The class list is typed once and reused on every worksheet tool. Before, each tool kept its own list, so a class of thirty had to be retyped when moving between worksheets.
- Each child can get their own difficulty level in a single print run by adding a level after their name. A mixed ability class no longer needs one print run per level.
- Four sheets can be printed on one page, so a class set for 30 children uses about 8 sheets of paper instead of 30.
- A high contrast version keeps guide lines visible after photocopying, where grey lines used to fade.
- A left handed layout shows the model letters at both ends of each line, so a left-handed child's writing hand no longer covers the example they are copying.
- Worksheets gained a Name and Date line, so completed sheets come back labelled.

### 16 September 2026

Every printable worksheet now has print settings for paper size, orientation, margins and an ink saver, and can be saved straight to a PDF made in the browser.

Parents and teachers get a sheet laid out for the paper they actually use, a PDF they can keep and reprint, and a lighter ink option for large print runs. Printed and downloaded sheets also carry a small QR code: scanning the paper reopens the tool that made it, so nobody has to retype a web address from a printed page. Ads no longer appear on printed sheets. The settings cover 297 printable pages.

### 14 September 2026

Letter coloring page downloads now give children a clean outline to color in, instead of an almost solid black letter. A single letter printed in landscape now fits on one sheet instead of spreading over three, which saves paper.

### 13 September 2026

On phones and tablets, UltraTextGen's top menu bar now fits the screen, so pages scroll normally instead of sliding sideways.

Before, the header was wider than the screen at every width below desktop size, by up to 404 pixels on tablets, so pages could be dragged sideways while reading or copying. The fix applies to all of the site's roughly 4,700 pages.

### 13 September 2026

The letter tracing worksheet now has its own page, with sheets for every letter A to Z and number 0 to 9, a whole alphabet sheet, print sizes, seven difficulty levels and stroke direction arrows. Before, letter tracing was hidden inside the name tracing page, so parents looking for single letter practice could easily miss it.

### 10 September 2026

On 384 more translated pages, UltraTextGen's generator buttons and controls (copy, save, share, safe mode and the style tabs) now appear in the page's own language instead of English, so people using the site in their language no longer have to guess what an English button does. The Malay pages, including the Malay homepage, got a translated generator for the first time.

### 10 September 2026

Two broken features were repaired.

- The invisible and blank character buttons, which gamers use to make empty or spaced names, copied nothing when clicked. All 311 of them, on 41 pages in 18 languages, now copy the character and confirm it.
- The "page not found" screen had lost its style samples and copy buttons in every language. They work again, so a mistyped link still leads somewhere useful.

### 6 September 2026

Every symbol and library page now lets you save favourite symbols with a star and share a symbol collection as a link or an image.

People gathering symbols for a bio, username or post can keep the ones they like and come back to them, or send a whole collection to a friend. Before, saving and sharing only worked on the text generators, and the 3,605 symbol and library pages offered copying and nothing else.

### 5 September 2026

The Zalgo glitch text generator now offers two stronger effects for creators and gamers who want more dramatic text, without assembling Unicode marks by hand.

A Thai Cascade mode makes the tall "Thai spike" effect by stacking a mark anywhere from 10 to 150 times, and an Extreme mode allows up to 100 marks per letter, where the classic mode stops at 20. Both are set with the generator's controls, and the decoder can clean either effect back into normal text. The new modes work on the English page and 11 translated versions.

### 1 September 2026

Visitors using translated symbol pages now get the same ready-made combination sets as English visitors, such as full chess sets and emoji combos, with the set names translated. 104 translated pages in 16 languages had been missing these sets.

---

## August 2026

### 31 August 2026

People who search for symbols and emoji in their own language are now far more likely to find a full collection written in that language. During August, UltraTextGen's translated symbol and emoji collections more than doubled, from 463 to 1,138.

The biggest single step was Spanish, which grew from 37 collections to 253. Korean, German, Japanese, Turkish, Dutch and Traditional Chinese also gained dozens of collections each.

### 27 August 2026

Styled text results can now be shared as an image, so they keep their look on apps that mangle special characters. Shared links also show a preview of the chosen style, so the person receiving the link sees the look before opening it. Sharing now also works on the glitch text, decorator, cursive and holiday pages.

While building this we found four styles that had been showing plain text instead of their style. They now display correctly.

### 27 August 2026

The symbol library home page in every language now lists all of that language's collections in one consistent layout, so readers can browse everything available in their language from one place.

Before, 266 translated collections could not be reached from their own language's library home page. For example, the Spanish library home page linked only 43 of its 253 collections. Library panels also switch properly to dark mode, and the Korean index is grouped by first consonant, the way Korean readers expect to scan a list.

### 25 August 2026

Each styled text result now has its own Share button. The link opens the generator with your text already filled in and the style you picked highlighted, so a friend sees exactly the result you meant. Before, the person you shared with landed on an empty generator.

### 16 August 2026

Leftover English was replaced with the page's own language across thousands of translated pages, making them easier to use for readers and for people using screen readers.

- The label that screen readers announce for the page trail now uses the page's language on 1,940 translated pages
- The language switcher and the "try it" cards were translated on hundreds more
- 119 Dutch pages showed the word "null" on their main button. It now shows a proper label.

### 16 August 2026

A new converter switches text between half width and full width characters, including letters, numbers, punctuation, spaces, Japanese katakana (with voiced marks) and Korean letters. Users who need text in one width no longer have to retype it character by character. The converter has its own Japanese and Korean pages.

### 14 August 2026

Symbol buttons now copy exactly the character they name, and screen readers now say what each symbol is.

- 172 buttons on 89 pages copied a look-alike character. For example, "Ohm sign" copied a Greek omega. People pasting a symbol now get the one they chose.
- 15,912 buttons on 530 pages were read out by screen readers as "Copy" followed by a raw symbol. They now give the symbol's name, so blind and low vision users can tell symbols apart.
- The 1,072 Egyptian hieroglyphs are now organised and named using the standard sign list, and several wrong labels were corrected.

### 14 August 2026

On 66 pages, tapping a question in the FAQ did nothing, so 313 answers could never be read. The questions now open, so visitors can read the answers those pages promised.

### 14 August 2026

On all 15 holiday and occasion pages, the "Emoji & Symbols" section showed a heading over an empty box. The emoji now load, so people writing a greeting can pick matching emoji on the same page. A Teacher Appreciation page was also added, with card messages grouped by who is writing.

### 14 August 2026

The graffiti letters page became a real graffiti name generator. Type a name, choose one of five styles (throw-up, tag, marker, spray or blockbuster), pick colors or a hollow outline for coloring in, and download it with a transparent background, ready to place on a poster, design or coloring sheet.

### 13 August 2026

Printable worksheets expanded beyond English, French, German, Italian, Polish and Portuguese, so more families and classrooms can print practice sheets in their own language.

- A new Indonesian printables section with tracing, bubble, block, cursive, coloring, calligraphy, dot-to-dot and cross-stitch sheets, with every control in Indonesian and metric paper sizes
- The Spanish section grew from 6 pages to 50, including coloring pages for every letter (with Ñ) and number, dot-to-dot letters and early reading practice

### 11 August 2026

Flag emoji pages now list every country flag, 195 in all, can be filtered by continent, and offer one click sets such as the EU, ASEAN and G20, so users can copy a whole group of flags at once instead of one by one.

The French, Italian, Japanese and Traditional Chinese flag pages had shown only 21 general flags and no country list; the Japanese page did not even include Japan's flag. These were fixed, and new Korean, Indonesian, Turkish, Dutch and Russian versions were added.

### 8 August 2026

Pages about invisible names had been recommending a blank character that players report Free Fire now blocks. The 26 affected pages, across 20 languages, now point Free Fire players to a character that works, and the name checker warns instead of approving the name, so players do not waste a paid rename card.

### 7 August 2026

The character counter was rebuilt to count the way each platform counts, so writers and social media users can trust that a post fits before they publish it.

- On X, emoji and styled letters count as two characters, as X counts them
- It shows where a post gets cut off behind "see more", so a long LinkedIn post no longer shows a green "fits" while most of it is hidden
- It shows when one extra character splits a text message into more parts
- It covers 38 fields across 17 platforms
- New counters for Japanese, Korean and Traditional Chinese

The update applies to all 15 language versions of the counter.

### 3 August 2026

The Instagram font page now asks where you are pasting: display name, bio, caption, story, comment or @username. It checks your text against that field's real limit, counts styled letters correctly, and for usernames names the exact characters Instagram will not accept, so users find out before Instagram rejects their change. The same tool is available on all 22 translated Instagram pages.

### 1 August 2026

Holiday and occasion pages now start with ready-to-copy wishes and messages, around 25 per occasion and grouped by who you are writing to, so someone writing a card or a message can start from a finished greeting instead of a blank box. The pages now give the actual date of the next occasion instead of saying "check a calendar", and four new occasions were added: Ramadan, St Patrick's Day, 4th of July and Graduation.

---

## July 2026

### 31 July 2026

The name checker, which tells gamers whether a styled name will be accepted before they spend a rename, now covers 16 games and platforms, up from 11. New additions are TikTok, Stumble Guys, Xbox, PlayStation and Clash Royale. The new Xbox, PlayStation and Clash Royale pages lead with names that will actually work, because those games reject fancy characters.

### 30 July 2026

UltraTextGen's symbol reference pages, which explain what a symbol means and how to type it, are now available in 15 languages, so people can look up a symbol in their own language. Across the site, translated symbol pages grew from 154 to 1,595 in two weeks. On these pages the copy buttons, labels and links now appear in the page's own language.

### 26 July 2026

Between 15 and 26 July, visitors to the English homepage were being sent to the French version of the site, whatever their language. This was caused by a redirect rule that our hosting read differently from how it was written. The English homepage now loads for everyone again.

### 26 July 2026

UltraTextGen now speaks Hungarian, Malay and Finnish, bringing the site to 30 languages. Each has its own homepage, font styles, Discord and Instagram pages and guides, and the Malay version adds Mobile Legends and Free Fire name tools for players in Malaysia.

### 25 July 2026

UltraTextGen's menus, footers and tool buttons now follow the language you are reading in, across all 28 translated languages, so readers can move around the site without dropping back into English.

Before, the top menu and footer were in English on every page, their links went to English sections, and the logo always led to the English homepage. Generator controls such as copy and save buttons, style tabs and counters are now translated too.

### 25 July 2026

A new Learn section gives parents and teachers a free guide to teaching handwriting, from first strokes and letters to b/d reversals, writing a name and moving on to cursive. Each chapter links straight to the worksheet that practises it, so reading about a skill and printing the practice sheet happen in one place. The section has 13 pages, including guides on dot-to-dots and on coloring for fine motor skills.

### 20 July 2026

The emoji combos collection gained 11 new aesthetics, including baddie, emo, weirdcore, cybercore and lovecore, growing from 112 to 200 ready-to-paste aesthetic combos for bios, captions and usernames. The Indonesian, Spanish and Portuguese versions were brought up to the same size shortly after.

### 19 July 2026

Teachers can now paste a list of names and print one personalised sheet per child in a single print job or PDF, instead of making and printing each sheet separately.

This works on name tracing, handwriting, coloring, dot-to-dot names and name puzzles, for up to 60 names. Sight word tracing also gained one tap packs for the Dolch and Fry word lists, and several tools can print every difficulty level in one go, from easiest to hardest.

### 19 July 2026

98 new printable pages were added, so parents and teachers can print the exact letter and style they need. Every letter now has its own cursive guide with stroke by stroke steps, its own cutting stencil and its own calligraphy page, and numbers 0 to 9 gained stencil and coloring pages. Each letter page links to the same letter in the other styles.

### 18 July 2026

Printed letters and worksheets now use the whole page, giving children bigger letters to trace and color and making better use of each sheet.

- A single printed letter or number now fills the sheet instead of printing at about 4 inches
- Name tracing sheets, name puzzles and cross-stitch charts no longer leave large parts of the page empty
- "Print the alphabet" can make a book with one letter per page, and the dot-to-dot alphabet prints as a 36 page A to Z and 0 to 9 book
- The Easy, Medium, Hard and Expert dot-to-dot levels now really differ; before, every level produced the same sheet

### 16 July 2026

UltraTextGen's three Discord guides, on safe name styling, text formatting and where fonts work, are now available in 27 languages, up from 6, so Discord users can read them in their own language.

### 15 July 2026

When you share a translated UltraTextGen page, the preview image now shows that page's own title in its own language and script, so the people you share with can see what the link is about.

373 translated pages got a preview image for the first time, and Arabic preview images, which had shown disconnected and reversed letters, now show properly joined text.

### 15 July 2026

The main image on 1,313 pages now loads first, so the top of each page appears sooner.

### 14 July 2026

UltraTextGen added ten languages in one week: Czech, Slovak, Croatian, Bosnian, Serbian, Romanian, Korean, Hindi, Traditional Chinese and Danish.

In the same week, pages written in languages other than English grew from 213 to 1,006, so far fewer visitors searching in their own language land on an English page.

### 14 July 2026

Popular single symbols and emoji now have their own pages, each explaining what the symbol is, how to type it and which look-alikes to avoid, so users can check they have the right character before they use it. 74 symbols such as √, ∞, €, © and the zodiac signs got pages, along with 48 popular emoji such as the heart, skull, fire and pleading face.

### 13 July 2026

Symbol names on UltraTextGen were checked against the official Unicode list and wrong labels were fixed, so users can trust that a symbol is what its label says. Hieroglyphs labelled as the wrong animals, moon phases all called "crescent", and emoji combos using the wrong emoji were corrected, and four currency signs that do not exist in Unicode were removed.

### 12 July 2026

Names with accents, such as María, Señor or Muñoz, now come out fully styled in UltraTextGen's text generator.

Before, an accented letter stayed plain while the rest of the word was styled, which broke the most common use of the site, styling your own name, for most languages other than English. 77 of the 112 styles now keep accented letters styled, up from 27.

### 12 July 2026

Every bubble letter from A to Z and every number from 0 to 9 now has its own printable page, so a parent can print exactly the character a child is learning. A bubble style that showed the wrong digit everywhere it appeared was also fixed: typing 9 gave "10".

### 12 July 2026

Printable worksheets arrived in French, Spanish, Portuguese, German, Italian and Polish, with the tools' controls translated. German parents can choose their child's school handwriting style (Grundschrift, SAS or VA) on the same worksheet, so practice at home matches what the child learns at school.

### 12 July 2026

Two new text tools: a scrolling text maker for bios and moving banners, and a repeat text tool that repeats a phrase up to 200 times or arranges it into pyramids, staircases and grids, without copying and pasting it over and over.

### 11 July 2026

New writing tools help people fit their text to where it is going.

- A word and character counter shows sentences, paragraphs and reading time, and checks your text against the limits of 26 platforms. It is available in 11 languages, and a live count also appears under the main text box.
- A case converter switches text to UPPERCASE, lowercase, Title Case, Sentence case and more without retyping it. Title Case keeps names like iPhone and NASA as they are, and Turkish dotted and dotless i convert correctly.

### 11 July 2026

The text to emoji tool was rebuilt. It now adds or swaps in matching emoji as you type and can turn emoji back into words, which makes it quick to decorate a caption or decode a message. It understands 1,247 words, instead of a small list that turned most sentences into nonsense, and works in 11 languages.

### 11 July 2026

New printables for gifts and crafts: a monogram maker for up to three initials, a cross-stitch letter chart maker, and ready-to-print cursive sheets for words such as Mom, Dad, Love and Happy Birthday.

### 10 July 2026

A new curved text tool bends your words into arcs, circles, waves, hearts, stars and 10 other shapes, with several lines of text, and saves the result as an image. Creators can make curved text for logos, badges and posts without design software.

### 10 July 2026

Five new printable tools and options for early learners:

- Connect-the-dots puzzles made from any name, with four difficulty levels, plus a ready-made dot-to-dot page for every letter
- Stroke direction arrows and numbered start points on tracing sheets for all 52 capital and small letters, so children learn how to form each letter
- A cut-apart name puzzle
- A party banner maker with one letter per flag
- Sight word tracing sheets

### 10 July 2026

Gaming name pages now check your decorated name against the real rules of 11 games and apps, including Free Fire, Mobile Legends, PUBG, Fortnite, Valorant, Roblox and Minecraft. They warn you about length, how symbols are counted and characters the game rejects, before you spend a rename card on a name that will fail.

### 10 July 2026

New kaomoji tools: build your own face part by part, paste a kaomoji to find out what it means, and share a face you made as a link. 23 new kaomoji collections were added, from shrugs and Lenny faces to bears and dividers, giving people more ready-made faces to copy.

### 10 July 2026

New ASCII tools convert text to and from decimal, hex, binary and octal, and make ASCII art banners with a default font made only of plain keyboard characters, so the banners work in terminals and code comments where special characters break.

### 9 July 2026

UltraTextGen opened a Printables section built for paper, not screens, giving parents and teachers free letter and name worksheets they can print at home or in class.

Key features at launch:

- Large bubble, block, cursive and calligraphy letter outlines to print, trace or color
- A coloring page maker that turns any name or word into a coloring sheet with borders and patterned fills
- A handwriting worksheet maker with seven difficulty levels, from bold dotted letters to a blank line
- A coloring page for every letter of the alphabet
- A large preview that shows exactly what will print

### 9 July 2026

17 new copy-paste styles were added to UltraTextGen's text generator, including vaporwave wide text, runes and other ancient scripts, emoji letters and keycap numbers, giving users more looks for names, bios and posts.

### 9 July 2026

New hiragana and katakana charts let learners tap any character to copy it, hide the romaji to test themselves, and print the chart or save it as an image for study away from the screen.

### 8 July 2026

UltraTextGen added six languages: Japanese, Thai, Russian, Arabic, Swedish and Norwegian. Arabic is the site's first right to left language. Each new language says plainly what works: symbols, emoji and kaomoji work in any script, while letter styles only change the letters A to Z, so users know what to expect before they try.

### 8 July 2026

The cursive page became a dedicated cursive tool, in English and nine other languages. It has a letter by letter A to Z explorer, copy-ready cursive alphabets, a printable A to Z practice sheet, and a name and signature maker with monograms and image download, so the same page serves someone styling a name, learning cursive or making an email signature.

### 7 July 2026

The tattoo fonts page became a lettering studio, in English and nine other languages. People planning a tattoo can preview a name in 10 tattoo letterings at real sizes, turn dates into Roman numerals, build two letter monograms, and browse 55 tattoo symbols with their meanings.

### 6 July 2026

The vertical text generator is now available in 10 more languages, and the invisible character tool, used for blank names in games such as Free Fire and Mobile Legends, is available in 11 languages.

### 3 July 2026

UltraTextGen's text generators now show a sample of each style as soon as the page opens, so you can browse looks before typing anything, and help you pick a style that will work where you paste it.

- A Preview button shows your text in mock-ups of Instagram, LinkedIn, Discord, X, WhatsApp and TikTok
- Each style says where it is safe to paste, and warns if your own device cannot display it
- The styles you copy most move to the top next time
- A Share button and a keyboard shortcut to copy the top result

### 3 July 2026

The vertical text tool was overhauled. It gained a visual layout picker, a one-word-per-line mode, spacing that survives Instagram and TikTok removing blank lines, and a counter showing whether the result fits a bio. Emoji, flags and skin tones now stay intact, so the stacked text looks the same after posting.

Before, 45 of its 88 result cards were exact duplicates, and one bubble style turned "Hello" into unreadable characters everywhere on the site. Both are fixed.

### 3 July 2026

The old Word Wrappers page, a fixed grid of 10 presets, became the Text Decorator. Users can pick a theme from 15 packs such as hearts, kawaii, gaming, gothic or birthday, decorate the whole text, each word or each letter, add their own emoji, layer a font underneath, and shuffle for new combinations, which gives far more creative control than choosing from a fixed list.

### 3 July 2026

The Zalgo glitch text generator gained one click presets, shows whether your result will fit a Discord name, an X post or an Instagram bio before you paste it, and can strip glitch marks back out of text. A strip of five ready-made versions appears under the result on the English page and all 10 translations, so users can copy a finished effect without adjusting any settings.

### 2 July 2026

The strikethrough page now offers 9 styles instead of 4, including heavy, wavy, slashed and strike plus underline. The underline page offers 6 instead of 2, including double, wavy and overline. Users have more ways to cross out or underline text for jokes, price drops or emphasis.

### 1 July 2026

If you type accented letters such as é, ñ or ü, UltraTextGen's generator now tells you up front which styles will leave those letters plain, and points you to the styles that keep them, so you are not surprised by a half-styled word after pasting. We also corrected pages that wrongly said accented letters would be styled in most fonts. (Most styles gained full accent support on 12 July.)

---

## June 2026

### 30 June 2026

The upside-down text tool was rebuilt with five clear options: upside down, backwards, mirror, flip each line and last word. Every letter now flips correctly, so flipped text reads properly for everyone who sees it. Before, some letters such as p, q and u had no upside-down version, and the page showed style tabs that returned nothing.

### 30 June 2026

The gothic fonts page now has more styles, gothic style numbers instead of plain digits, tap to copy alphabet charts, and a check that tells you whether each style will display on your device. A new Old English page helps with name tattoos, jerseys and memorial dates, including a tool that turns a year into blackletter Roman numerals.

### 30 June 2026

UltraTextGen is now available in Tagalog, and Indonesian visitors got their own pages for aesthetic symbols, kaomoji, small text and popular game names. Indonesian pages grew from 2 to 9 during June.

### 29 June 2026

The redacted text tool now blacks out the words you actually type, keeping their length, and can hide chosen words or every other word, so a redacted post looks like a real redacted document. Before, it replaced any text with the same fixed pattern, so the result ignored what you wrote.

### 29 June 2026

UltraTextGen's text generators can now style only the first line of your text and leave the rest plain. A post's opening line stands out while the rest stays easy to read, including for people using screen readers. Your choice is remembered.

### 28 June 2026

The bubble letters page now lets you pick any letter or number and get a large outline to print, trace or color, download it as an image, or print a full A to Z bubble alphabet. Parents and teachers who wanted bubble letters on paper, not just copy-paste text, could now get them. This was the site's first printable, and the start of what became the Printables section.

### 28 June 2026

The Indonesian, Spanish, Portuguese, Polish, French, Italian, Vietnamese, German and Turkish homepages gained step by step help in their own language, tap to copy A to Z alphabets in popular styles, and ready-made symbol sets, so visitors can copy styled letters without typing anything.

### 27 June 2026

The cursive generator gained five new script styles and now shows matching cursive numbers instead of plain digits, so names and dates look consistent in one style.

### 13 June 2026

When you share an UltraTextGen page on social media or in a chat, it now shows a preview image made for that page instead of a generic logo, so the link shows what it leads to. The translated homepages show a preview in their own language. By the end of June, 339 pages had their own preview image, up from none.

### 13 June 2026

The symbol and emoji library more than doubled, from 61 collections to 146, giving people many more ready-to-copy sets for everyday needs. New collections include Greek letters, fractions, keyboard and Braille symbols, laundry care symbols, emotion emoji sets, alt codes and symbols for Chinese, Japanese, Korean and Hindi. The library reached 255 collections by the end of June.

### 7 June 2026

The before and after emoji page became a tool for "transformation" captions, such as fitness, glow-up, career or study journeys. Users pick a journey, style their text, choose an inline or stacked layout and copy a ready-made caption, instead of assembling the emoji themselves.

### 2 June 2026

UltraTextGen's text generator can now save the styles you like. They appear in a "Your saved styles" section at the top of the generator the next time you visit, with no account needed, so regular users do not have to hunt for a favourite style again. Saved styles are kept on your own device.

### 2 June 2026

The bio font tool now lets you pick the platform (Instagram, TikTok, Discord, X or Tinder), shows a live character count and a preview of how your bio will look, and includes ready-made bio templates and dividers, so you can see that a bio fits and looks right before you paste it. Some heart symbols that appeared as empty boxes on common devices were replaced.

---

## May 2026

### 27 May 2026

The Discord page now asks where your text is going: display name, server nickname, About Me, chat, channel name or role. It shows a Discord style preview with that place's character limit, suggests styles that work there, and explains what does and does not need Nitro, so Discord users can style text that will actually save and display.

### 18 May 2026

The Spanish, French, Portuguese, German, Indonesian, Italian, Dutch, Turkish, Polish and Vietnamese homepages were rewritten from scratch in natural local language, using the words people actually use and the places they paste text, such as Free Fire nicknames, WhatsApp statuses and Instagram bios, instead of stiff translated English.

---

## April 2026

### 28 April 2026

The symbol library's front page became a searchable A to Z directory, so finding the right collection takes a search instead of a long scroll. You can jump to any letter, search by name, and filter by subject, platform or use case. It also works fully with a keyboard and screen reader, with a labelled search box and a live count of matching collections.

### 26 April 2026

Twelve new symbol collections were added for the looks people use in bios and usernames: coquette, cottagecore, kawaii, Y2K, goth, bows, moons, crowns, whisper text and aesthetic borders, plus Discord and Roblox symbol sets.

On the same day, 127 missing symbols were added to existing pages: 90 arrows, 8 currency signs and 29 runes.

### 13 April 2026

Eight new symbol collections arrived, including every Egyptian hieroglyph in Unicode (all 1,072), Norse and Anglo-Saxon runes, accent marks, dashes, slashes, crosses and road sign symbols. Accent marks now display on a placeholder circle, so you can see and copy them cleanly.

### 1 April 2026

Twelve of UltraTextGen's most used symbol collections were checked against the official Unicode lists and 153 missing symbols were added, including arrows, check marks, faces, hand gestures, sparkles and email icons, so users are more likely to find the exact symbol they came for.

---

## March 2026

### 31 March 2026

The Symbol Library launched: themed collections of copy and paste symbols and emoji, such as hearts, stars, arrows, chess, music, zodiac, currency, weather, food, sports and kaomoji, plus symbols for Instagram, TikTok, X and LinkedIn. Users can find symbols by theme instead of searching character tables. The library grew from 3 pages to 42 in one week.

### 31 March 2026

Twelve symbol pages were checked against the official Unicode lists and completed, growing from 374 to 502 symbols. Chess, music, weather, currency, card suit, zodiac and other pages now carry the full set, with duplicates and misfiled symbols fixed. Extra chess pieces that showed as empty boxes now display properly.

### 31 March 2026

The LinkedIn symbols page grew from 97 symbols to 533, covering bullets, arrows, check marks, numbers, dividers, maths and currency, plus ready-made combinations, giving professionals more ways to structure a post or profile. Combination buttons that had copied only their first character now copy the whole combination.

### 31 March 2026

After the translated homepages launched, some visitors to the English homepage were shown French text or sent to the French page, depending on their browser language. This was fixed so the main address always shows English and each language has its own page.

### 24 March 2026

UltraTextGen's homepage generator became available in 10 more languages on 23 March: French, German, Spanish, Portuguese, Italian, Dutch, Polish, Turkish, Indonesian and Vietnamese. Each language has its own address and a language switcher, so visitors can use the tool in their own language. The glitch text generator followed in the same 10 languages the next day.

### 9 March 2026

A new Zalgo glitch text generator adds stacked marks to your text for spooky usernames, gaming text and posts. You choose from 5 types of marks, where they go (above, through or below) and 8 shapes for the effect, such as wave, pyramid or steps. A decoder turns glitched text back into normal text.

### 7 March 2026

UltraTextGen's main generator became easier to use.

Key fixes:

- A clear "Copied!" message, or a visible error if copying fails, where failures used to be silent
- The search bar on the page works; before, only the one in the header did anything
- A one tap button to clear the text box
- Dark mode is remembered on every page, where before many pages ignored it
- Leftover placeholder text such as "Ad content here" is gone

### 6 March 2026

A new vertical text generator stacks your words from top to bottom for bios and posts, with 12 layouts including staircase, pyramid, diagonal, box and two columns, so eye-catching layouts no longer need line-by-line manual editing.

### 4 March 2026

A new flag emoji page lists all 195 country flags, filterable by region, each copyable in one click. The flags display as images, so users can see and pick the right flag even on computers that cannot draw flag emoji.

---

## February 2026

### 28 February 2026

Every UltraTextGen page now has the same header, with links to Guides, Categories and Use cases, each opening a directory page, so visitors can reach any tool from wherever they are. Before, 37 of the site's 42 pages had none of these links, so most tools and guides could only be found from the homepage.

### 26 February 2026

New tools beyond fonts: turn a sentence into emoji, copy ready-made emoji combinations for captions, frame a message with "before and after" emoji, and build a LinkedIn headline with clean separators and LinkedIn-safe fonts.

### 19 February 2026

Twelve "classified" styles were added that black out or shade your text, for redacted document and spoiler style posts. This brought the site to 65 styles in 10 families.

### 14 February 2026

Dedicated pages for the apps people paste into grew to 11: Instagram, TikTok, X, WhatsApp, Discord, Facebook, LinkedIn, YouTube, Snapchat, Telegram and Pinterest. Each page also now shows every style, so users are no longer limited to a partial list. Before, platform pages hid some styles; the WhatsApp page, for example, hid 14 of 53.

### 8 February 2026

The style collection more than doubled in its first week, from 20 to 53 styles. Bubble text now comes in 12 versions, a new word wrapper set puts each word in its own brackets or arrows, and strikethrough and underline got their own families.

### 5 February 2026

A new upside-down text generator offers 11 ways to flip your words, including full flips, mirror text and reversed order.

### 3 February 2026

Each font family, such as bold, cursive, gothic and bubble, got its own page showing just those styles, so you can go straight to the look you want.

### 2 February 2026

You can now frame your styled text with 161 ready-made decorations, including symbols, frames, dividers, arrows, emoji and flags, up from 34.

---

## January 2026

### 31 January 2026

UltraTextGen launched as a free fancy text generator. Type once and get your words in 20 copy and paste styles, including bold, italic, cursive, gothic, bubble, strikethrough and underline, with one tap copying, style search and a dark mode.
