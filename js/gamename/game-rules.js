/* ==========================================================
   game-rules.js
   Per-game nickname rule engine for UltraTextGen.

   The one thing no nickname site does: tell the player whether
   the styled name they are about to copy will actually SURVIVE
   the game's rename screen — before they spend a Name Change
   Card, diamonds, UC, or a 14-day cooldown on a rejected paste.

   Data:    UltraTextGen.gameRules.RULES          (per-game rule table)
   Logic:   UltraTextGen.gameRules.analyze(str, gameId)
   UI:      UltraTextGen.gameRules.initChecker(config)

   analyze()'s report includes perChar: a per-grapheme pass/warn/reject
   verdict (see charVerdict), which initChecker renders as a small
   glyph-survival panel — which specific characters in THIS name are the
   ones that might get boxed or stripped, not just an aggregate badge.

   Rules are structural (limits, weighting, charset policy) and live
   here so twenty pages share one maintenance point. All UI labels
   are passed in via config.text, so the same engine drives EN, ID,
   VI, PT, TR… pages — same pattern as tag-studio.js.
   ========================================================== */
(function () {
  "use strict";

  const ns = (window.UltraTextGen = window.UltraTextGen || {});

  /* ============================
     Rule table
     limit        max glyphs the name field accepts
     min          min glyphs
     weighted     true = decorative Unicode counts as 2 glyphs (Free Fire)
     weightUncertain
                  true = the field is BELIEVED to count something other than
                  glyphs, but the rule is not sourced. `effective` stays at 1x
                  (we never assert an unverified limit), and instead a name that
                  fits at 1x but would NOT fit counting UTF-8 bytes raises a
                  "weight-uncertain" warning. Use this instead of guessing at
                  `weighted` when the evidence is a pile of player reports rather
                  than a document.
     asciiPattern set = the field only accepts this charset (username-locked
                  games); everything else is rejected outright. The name is
                  historical: Xbox's pattern is not ASCII-only.
     charPattern  optional per-glyph version of asciiPattern for the character
                  panel, for patterns with positional rules (must start with a
                  letter, no separator at the end) that a single glyph cannot
                  satisfy on its own
     uncountedMarks
                  optional regex of combining marks the field does not count
                  as characters (Xbox counts "rendered characters", so a Thai or
                  Devanagari letter plus its diacritic is one)
     noSpace      true = a plain space is rejected (invisible chars instead)
     field        which name this rule describes: 'display' or 'username'
     ============================ */

  // Xbox modern gamertag letters, from Microsoft's own two lists. Only scripts
  // on BOTH are accepted: the player-facing gamertag FAQ (13 alphabets: basic
  // Latin, Latin-1, Latin Extended-A, Hangul, hiragana, katakana, CJK, Bengali,
  // Devanagari, Cyrillic, Greek, Thai) and the GDK range table that games are
  // built against. The GDK table also lists Arabic, Hebrew, Urdu and an
  // apostrophe, which the player FAQ does not, so those stay rejected here
  // until an in-console test settles them. Digits are Latin 0-9 only ("We only
  // support numbers in Latin-based alphabets"); × and ÷ are excluded.
  // Sources, verified 2026-09-25:
  //   https://support.xbox.com/en-US/help/account-profile/profile/gamertag-update-faq
  //   https://learn.microsoft.com/en-us/gaming/gdk/docs/services/fundamentals/identity/user-profile/gamertags/live-modern-gamertags-unicode
  const XBOX_LATIN = "A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u017F"; // Latin, Latin-1, Latin Ext-A
  const XBOX_BASE =
    XBOX_LATIN +
    "\\u0390-\\u03CE\\u0400-\\u045F" +                      // Greek, core Cyrillic
    "\\u0904-\\u0939\\u0985-\\u09B9" +                      // Devanagari, Bengali letters
    "\\u0E01-\\u0E30\\u0E32\\u0E33\\u0E40-\\u0E46" +        // Thai letters
    "\\u1100-\\u1112\\u1161-\\u1175\\u11A8-\\u11C2\\uAC00-\\uD7A3" + // Hangul
    "\\u3041-\\u3096\\u30A1-\\u30FA\\u4E00-\\u9FFF";        // kana (no ー), CJK
  const XBOX_MARK = "\\u0900-\\u0903\\u093A-\\u094F\\u0E31\\u0E34-\\u0E3A\\u0E47-\\u0E4E";
  const XBOX_WORD = "[" + XBOX_BASE + XBOX_MARK + "0-9]";
  const RULES = {
    // Free Fire: Garena's patch notes (OB43 in seven regional editions, OB53-OB55)
    // and its help pages never say which characters a nickname may contain. The
    // U+3164 block rests on player and tool-site reports only (e.g. a Vietnamese
    // OB55 test reporting a "ten nhay cam" / sensitive-name error), so it stays a
    // warning, never a fail. `weighted` is the stricter reading of conflicting
    // reports, not a documented rule. Verified 2026-09-25:
    //   https://ff.garena.com/en/article/1317/  (OB43 notes, silent on names)
    //   https://ffsuporte.garena.com/support/solutions/articles/154000130473-como-faco-para-trocar-meu-nickname-
    ff: { label: "Free Fire", limit: 12, min: 1, weighted: true, noSpace: true, field: "display", reportedBlocked: "ㅤ" },
    // Mobile Legends: 4-20. The in-game rename box reads "Names should have no
    // more than 4-20 characters and should not include illegal characters"
    // (screenshot, r/MobileLegendsGame post 1wkghzu, 2026-09-19). Styled
    // characters are reported to use 2-3 each; that is undocumented, so the
    // count stays at 1x here. Verified 2026-09-25.
    ml: { label: "Mobile Legends", limit: 20, min: 4, weighted: false, noSpace: false, field: "display" },
    // Krafton publishes NO name rules for PUBG Mobile. The help centre article
    // ("How do I change my in-game nickname?", unchanged since at least 2022)
    // documents only the Rename Card flow — level-10 Growth Mission, Shop ->
    // Cards, one use per day — and says nothing about length, minimum, charset,
    // price, or what happens when a name is rejected. The 14 here comes from the
    // client's own error string, "Name cannot exceed 14 characters", quoted with
    // identical wording across independent community sources and with its own
    // troubleshooting-video genre. That is strong evidence of a real client
    // string, but it is not a document — treat it as such.
    // Beware: the "4-16 characters, letters/digits/hyphen/underscore only" rule
    // circulating for this game is Krafton's PUBG: BATTLEGROUNDS (PC) policy,
    // laundered into mobile articles. It is wrong here.
    // weightUncertain: players repeatedly report the 14-character error firing
    // on names that LOOK shorter than 14. The reports fit a UTF-8 byte count,
    // not UTF-16 units: a 13-character BGMI name with six "ē" (13 UTF-16 units,
    // 19 bytes) got "it should not exceed 14 characters" (r/BGMI 1hjtgp4,
    // 2024-12-22; a reply: "special characters take 2 spaces"), and PUBG Mobile
    // players put one decorative symbol at about 3 letters (r/PUBGMobile
    // 13bgg3v, 2023-05-08) — ꧁ ༒ ★ are 3 bytes each. The same 14 limit applies
    // on BGMI. Nobody documents the counting behaviour, so we do NOT assert it:
    // `effective` stays at 1x and we only warn inside the ambiguous band. One
    // controlled in-client test would settle it. Verified 2026-09-25.
    pubg: { label: "PUBG Mobile", limit: 14, min: 1, weighted: false, weightUncertain: true, noSpace: true, field: "display" },
    // Clash of Clans: 2-15 characters, first rename free (unlocks at Town Hall
    // 5), then Gems starting at 500 and rising by 500 each time. strict because
    // Supercell's own article carries the same warning as Clash Royale's:
    // emoji, special characters and non-Latin letters "may not be displayed
    // properly" and can make a name appear invisible to other players.
    // https://support.supercell.com/clash-of-clans/en/articles/how-to-change-your-username.html
    // (verified 2026-09-25)
    coc: { label: "Clash of Clans", limit: 15, min: 2, weighted: false, noSpace: false, field: "display", strict: true },
    // Lien Quan: 12 comes from Vietnamese guides (2022-2024) and a Garena
    // Thailand RoV FAQ (search snippet); Garena VN's own notices mention "so ki
    // tu quy dinh" without the number. Whether symbols count double is
    // unverified. Verified 2026-09-25.
    lienquan: { label: "Liên Quân Mobile", limit: 12, min: 1, weighted: false, noSpace: true, field: "display" },
    standoff2: { label: "Standoff 2", limit: 16, min: 2, weighted: false, noSpace: false, field: "display" },
    // Discord has two name fields, and this one is the DISPLAY name: at least 1
    // and at most 32 characters, and the article lists "special characters,
    // spaces, emoji, uppercase, lowercase and non-Latin characters" as allowed
    // (Discord Help, "New Usernames & Display Names",
    // support.discord.com/hc/en-us/articles/12620128861463, read 2026-10-08 and
    // again 2026-11-17). `anyScript`: a letter, mark or digit of any script is
    // the player's own name, not an unknown character, so 민준, José or राहुल
    // pass here instead of warning that they may show as boxes. Symbols the
    // engine does not know still warn: that warning is about how a device
    // draws them, which the article does not settle. The username is a
    // different field with different rules: `discordUsername` below.
    discord: { label: "Discord", limit: 32, min: 1, weighted: false, noSpace: false, field: "display", anyScript: true },
    // Discord USERNAME (the unique @name), same article: 2 to 32 characters,
    // only a-z, 0-9, underscore and period, no two periods in a row, unique,
    // case-insensitive and forced to lowercase (so a capital is lowered, not
    // refused, and the pattern accepts it). No page offers this tab yet; it is
    // here so the two Discord fields are never checked as one.
    discordUsername: {
      label: "Discord (username)", limit: 32, min: 2, weighted: false, noSpace: true, field: "username",
      asciiPattern: /^(?!.*\.\.)[A-Za-z0-9_.]+$/, charPattern: /^[A-Za-z0-9_.]+$/
    },
    tiktok: { label: "TikTok", limit: 30, min: 1, weighted: false, noSpace: false, field: "display" },
    // Epic display name: 3-16 characters, changeable once every two weeks.
    // Epic publishes no character list, so decorative Unicode stays a warning.
    // https://www.epicgames.com/help/en-US/c-202300000001645/c-202300000001753/what-are-the-rules-for-creating-my-display-name-a202300000016056
    // (verified 2026-09-25)
    fortnite: { label: "Fortnite", limit: 16, min: 3, weighted: false, noSpace: false, field: "display", strict: true },
    // Riot ID game name: 3-16 characters, tagline 3-5 alphanumeric, one free
    // change every 90 days and no paid changes (Riot Support, Riot ID FAQ and
    // "Changing Your Riot ID"). The player FAQ says "alphanumeric"; Riot's
    // developer FAQ says "Any Unicode Letter is supported". Symbols are in
    // neither, which is why decoration is a warning here, not a pass.
    // https://support.riotgames.com/en-us/riot/account/riot-id-faq (verified 2026-09-25)
    valorant: { label: "Valorant (Riot ID)", limit: 16, min: 3, weighted: false, noSpace: false, field: "display", strict: true },
    // Roblox @username: matches Roblox's own sign-up validator exactly, observed
    // 2026-09-25 at auth.roblox.com/v1/usernames/validate: "Usernames can be 3 to
    // 20 characters long", "Only a-z, A-Z, 0-9, and _ are allowed", "Usernames
    // can have at most one _", "Username can't start or end with _", "Username
    // cannot contain spaces".
    roblox: {
      label: "Roblox (username)", limit: 20, min: 3, weighted: false, noSpace: true, field: "username", asciiPattern: /^[A-Za-z0-9_]+$/, singleUnderscore: true,
      charsetNote: "Roblox usernames take only letters A to Z, numbers 0 to 9 and one underscore."
    },
    // Roblox display name: 3-20 characters, free, once every 7 days (Roblox
    // help centre). strict since 2026-09-25: Roblox's own display-name validator
    // (users.roblox.com/v1/display-names/validate, the sign-up path) answered
    // "Display name contains invalid characters" for every decorated name we
    // tried: stars, hearts, emoji, bold math letters, Cyrillic, kana, Hangul,
    // Han, accented Latin, the Hangul filler and a period. Plain letters,
    // numbers, one inner underscore and single spaces passed. Roblox's help
    // centre lists Japanese as a beta "not available to all users", and the
    // account-settings path needs a signed-in test, so this warns rather than
    // fails until that test is run.
    // https://en.help.roblox.com/hc/en-us/articles/4401938870292
    robloxDisplay: { label: "Roblox (display name)", limit: 20, min: 3, weighted: false, noSpace: false, field: "display", strict: true },
    // Minecraft Java profile name: up to 16 characters, one change every 30
    // days (Minecraft Help Center). The 3-character minimum and the
    // letters/digits/underscore set are not in that article.
    // https://help.minecraft.net/hc/en-us/articles/360034636712 (verified 2026-09-25)
    minecraft: { label: "Minecraft", limit: 16, min: 3, weighted: false, noSpace: true, field: "username", asciiPattern: /^[A-Za-z0-9_]+$/ },
    // Social @usernames, each from the platform's own help or developer page (verified 2026-11-21). Only rules
    // those pages state are hard rules; a rule the page does not state stays a warning or is left out. Instagram
    // publishes no username length or character set, and TikTok's help pages returned no text on 2026-11-21, so
    // neither has an entry here.
    // Snapchat: "Usernames must be at least 3 characters, but cannot be longer than 15 characters"; "can only
    // contain Latin letters, numbers, and one of -, _, or . but no special characters"; "must start with a letter";
    // "must end in a letter or number"; "cannot include or be a phone number". Snapchat does not define a phone
    // number, so a run of 7+ digits is a warning, not a fail.
    //   https://help.snapchat.com/hc/en-us/articles/7012349845140
    snapchatUser: {
      label: "Snapchat (username)", limit: 15, min: 3, weighted: false, noSpace: true, field: "username",
      asciiPattern: /^[A-Za-z](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/, oneSeparator: /[-_.]/g, digitRunWarn: 7,
      charsetNote: "Snapchat usernames take only Latin letters and numbers, start with a letter and end with a letter or number."
    },
    // Telegram public username: "Length: 5-32 characters." "Accepted characters: a-z (case-insensitive), 0-9 and
    // underscores."
    //   https://core.telegram.org/method/account.updateUsername  https://telegram.org/faq
    telegramUser: {
      label: "Telegram (username)", limit: 32, min: 5, weighted: false, noSpace: true, field: "username",
      asciiPattern: /^[A-Za-z0-9_]+$/, charsetNote: "Telegram usernames take only a to z, 0 to 9 and underscores."
    },
    // WhatsApp username: "Usernames can be between three and 35 characters long"; "You can use latin characters,
    // numbers, periods and underscores." Blocked key words are given as examples ("such as: bank, government,
    // police, and verified"), not a full list, so they warn.
    //   https://www.whatsapp.com/usernames-faq
    whatsappUser: {
      label: "WhatsApp (username)", limit: 35, min: 3, weighted: false, noSpace: true, field: "username",
      asciiPattern: /^[A-Za-z0-9._]+$/, blockedWords: ["bank", "government", "police", "verified"],
      charsetNote: "WhatsApp usernames take only Latin letters, numbers, periods and underscores."
    },
    // Pinterest username: "Needs to be between three and 30 characters"; "made up of just letters or a combination
    // of letters, numbers and underscores"; "Cannot have spaces, punctuation marks or be made up of just numbers".
    //   https://help.pinterest.com/en/article/edit-your-profile
    pinterestUser: {
      label: "Pinterest (username)", limit: 30, min: 3, weighted: false, noSpace: true, field: "username",
      asciiPattern: /^[A-Za-z0-9_]+$/, notDigitsOnly: true,
      charsetNote: "Pinterest usernames take only letters, numbers and underscores."
    },
    // Stumble Guys' rename screen enforces 4-12 characters, first rename free
    // then 100 gems each (Stumble Guys Help Center,
    // https://stumbleguys.helpshift.com/hc/en/4-stumble-guys/faq/61-is-it-possible-to-change-your-in-game-name/
    // verified 2026-09-25) and its official UI form-validates against symbol characters —
    // but players widely report styled Unicode letters (Cyrillic/Greek/small
    // caps look-alikes) and common decorative symbols (crowns, stars, arrows)
    // surviving in practice, the same "may not always stick" profile as
    // Fortnite/Valorant, hence strict rather than an outright block.
    stumbleguys: { label: "Stumble Guys", limit: 12, min: 4, weighted: false, noSpace: false, field: "display", strict: true },
    // Xbox Gamertags accept letters from 13 alphabets, Latin digits and single
    // spaces, and must start with a letter; symbols, emoji and styled Unicode
    // (bold/script math letters, small caps) are rejected at any length. See
    // XBOX_BASE above for the exact ranges and sources. Xbox counts "rendered
    // characters", so a Thai or Devanagari diacritic does not add one
    // (uncountedMarks).
    // Length has two tiers. Microsoft's support page, read 2026-11-17: "Gamertags
    // can be up to 15 characters long, including spaces. They can't start with
    // a number. Gamertags that are 13 characters or longer must be unique and
    // contain only Latin alphanumeric characters and no special characters."
    // The gamertag FAQ, read the same day: "either a 15-character max, unique
    // alphanumeric name, or a 12-character max, Unicode-based name of your
    // choice, with an auto-generated suffix if the gamertag is shared", and
    // "only gamertags made with Latin-based alphabets ... are eligible to be new
    // gamertags with no suffix".
    //   https://support.xbox.com/en-US/help/account-profile/profile/change-xbox-live-gamertag
    //   https://support.xbox.com/en-US/help/account-profile/profile/gamertag-update-faq
    // So: up to 12 is the guaranteed limit (`suffixLimit`) and keeps the counter
    // at "/ 12". 13 to 15 in Latin letters, digits and spaces (`longPattern`) can
    // be accepted, but only if nobody else has the name, which this page cannot
    // know: that is a warning ("unique-required"), never a rejection. 13 or more
    // with any non-Latin letter is over the 12 that applies to it, a failure.
    // Until 2026-11-17 every name over 12 failed, which told a player a unique
    // 14-letter Latin gamertag would be refused when Microsoft says it can be taken.
    xbox: {
      label: "Xbox Gamertag", limit: 15, suffixLimit: 12, min: 1, weighted: false, noSpace: false, field: "username",
      asciiPattern: new RegExp("^[" + XBOX_BASE + "]" + XBOX_WORD + "*(?: " + XBOX_WORD + "+)*$"),
      charPattern: new RegExp("^[" + XBOX_BASE + XBOX_MARK + "0-9 ]+$"),
      longPattern: new RegExp("^[" + XBOX_LATIN + "0-9 ]+$"),
      uncountedMarks: new RegExp("[" + XBOX_MARK + "]"),
      uniqueNote: "Over 12 characters: Xbox takes up to 15 only for a gamertag nobody else has, written in Latin letters, numbers and spaces. Only Xbox's availability check can tell you whether it is free."
    },
    // PSN Online IDs are plain ASCII only (no styled Unicode, ever): 3-16
    // characters, must start with a letter, then letters/numbers/hyphens/
    // underscores only (Sony's own account-signup documentation).
    psn: { label: "PSN Online ID", limit: 16, min: 3, weighted: false, noSpace: true, field: "username", asciiPattern: /^[A-Za-z][A-Za-z0-9_-]*$/, charPattern: /^[A-Za-z0-9_-]+$/ },
    // Clash Royale names: 2-15 characters, first change free from King Tower
    // Level 4, then Gems at a rising price (Supercell Support). Supercell's
    // own article warns that emoji, special characters and non-Latin letters
    // "may not be displayed properly" and can make a name appear invisible to
    // other players, so decorative Unicode is a warning here (strict) rather
    // than safe. Clash of Clans' article carries the identical warning.
    // https://support.supercell.com/clash-royale/en/articles/how-to-change-your-username-3.html
    // (verified 2026-09-25)
    clashroyale: { label: "Clash Royale", limit: 15, min: 2, weighted: false, noSpace: false, field: "display", strict: true },
    // YouTube channel names (display names) accept Unicode freely — styled
    // letters, symbols and emoji all save. Google's own help pages document
    // the rename throttle ("You can change your channel name twice within a
    // 14-day period", support.google.com/youtube/answer/2657964) but publish
    // NO character maximum for the name field; the 50 here is the widely
    // reported client-side limit and matches the field's observed maxlength,
    // not a Google document — treat it like PUBG's 14 (real client behaviour,
    // no official source; still true on 2026-09-25, when the article's only
    // name rule was the 14-day throttle). One caveat worth knowing that this engine cannot
    // encode: since 2022 YouTube limits names spelled ENTIRELY in lookalike
    // special characters (its own example: "¥ouⓉube") as an impersonation/
    // spam measure — decorated-but-readable names pass, all-symbol names can
    // be rejected. The page copy owns that nuance.
    youtube: { label: "YouTube (channel name)", limit: 50, min: 1, weighted: false, noSpace: false, field: "display" },
    // YouTube @handles are the opposite field: 3-30 characters, letters and
    // numbers plus underscores, hyphens, periods and Latin middle dots (·) —
    // none of those four at the start or end — unique across YouTube, and no
    // decorative Unicode ever (support.google.com/youtube/answer/11585688,
    // verified 2026-09-25).
    // Google also allows letters from ~75 non-Latin scripts with SHORTER
    // script-specific limits (Han/Hangul 1-10, kana/Ethiopic 2-20); this
    // ASCII pattern validates the Latin path only, so the page's fail copy
    // must say "plain letters and numbers" rather than claim non-Latin
    // handles are impossible.
    youtubeHandle: { label: "YouTube @handle", limit: 30, min: 3, weighted: false, noSpace: true, field: "username", asciiPattern: /^[A-Za-z0-9](?:[A-Za-z0-9._·-]*[A-Za-z0-9])?$/, charPattern: /^[A-Za-z0-9._·-]+$/ },
    // VRChat Display Names are 4-15 characters, must be unique, and can only be
    // changed once every 90 days (30 days with VRC+), per VRChat's own "I'd
    // like to change my name" help article — by far the longest rename cooldown
    // of any rule in this table, which is exactly why checking before pasting
    // matters here. https://help.vrchat.com/hc/en-us/articles/1500002248601-I-d-like-to-change-my-name
    // (verified 2026-09-25)
    // Charset: VRChat publishes no allowed-character list. The Ask forum thread
    // requesting one (opened 2024-07-26,
    // https://ask.vrchat.com/t/looking-for-a-competitive-list-of-symbols-and-fonts-for-nicknames/25799)
    // still had no staff reply on 2026-09-25; users there report that most
    // Unicode works but "not all unicodes do". So this is
    // strict (decorative Unicode flagged as a warning) rather than safe or
    // blocked. Deliberately NOT weighted: the widely-repeated claim that some
    // Unicode counts as two characters here could not be verified against
    // VRChat documentation or any staff response, so it is not encoded.
    vrchat: { label: "VRChat (display name)", limit: 15, min: 4, weighted: false, noSpace: false, field: "display", strict: true }
  };

  /* ============================
     Clan/guild TAG fields

     A clan tag field is NOT the name field, and treating them as one is the
     single most common error in this space — every competing generator we
     looked at offers decorated `꧁TAG꧂` output "for PUBG", where the actual
     clan tag field is ASCII-only and four characters long.

     kind tells the player which situation they are in, because it decides
     whether decoration is even legal:
       "dedicated"  the game has its own tag field with its own rules; the tag
                    is stored separately and prefixed onto your name by the game
       "folded"     no tag field exists; players put the tag inside their own
                    display name, so it spends the display-name budget
       "guild"      there is a clan/guild NAME but member names are not prefixed
                    with a tag, so there is nothing to budget against
       "identifier" "clan tag" here means an auto-generated #ABC123 code used to
                    FIND a clan — you cannot choose it (Supercell games)
       "unknown"    the field exists but we have no source we trust. We say so
                    rather than publishing a number.

     Only entries with a first-party or wiki-grade `source` carry a `limit`.
     Where sources disagree (Call of Duty: 4 vs 5 vs 6 across secondary
     articles, with the authoritative wiki Cloudflare-blocked) we ship
     kind:"unknown" and no number. Being confidently wrong is worse than being
     silent on a page whose entire pitch is "check before you spend 990
     G-COIN".
     ============================ */
  const TAG_FIELDS = {
    pubgPc: {
      label: "PUBG: BATTLEGROUNDS (PC/Console)", kind: "dedicated",
      limit: 4, min: 2, noSpace: true,
      asciiPattern: /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
      minAlnum: 2, cost: "990 G-COIN",
      // Krafton's own patch notes, not the wiki: "Requirement: 2-4 characters,
      // uppercase letters of the English alphabet, numbers, hyphen (-),
      // underscore (_)", first character a letter or number, no spaces, at
      // least 2 letters/numbers, and a Clan Tag Change costs 990 G-COIN.
      // Lowercase is still accepted by this pattern because a tag typed in
      // lowercase has not been shown to be refused rather than capitalised.
      // PUBG: BATTLEGROUNDS Patch Notes - Update 23.2, 2023-05-10 (verified 2026-09-25):
      // https://store.steampowered.com/news/app/578080/view/5140340308864886422
      source: "PUBG: BATTLEGROUNDS Patch Notes, Update 23.2"
    },
    // PUBG MOBILE is a different product with a different clan system, and
    // Krafton documents neither its tag length nor its charset. Do NOT copy
    // the PC numbers above into it — that laundering is exactly the error
    // warned about on RULES.pubg.
    pubgMobile: { label: "PUBG Mobile", kind: "unknown" },
    codm: { label: "Call of Duty (Warzone / MW / Mobile)", kind: "unknown" },
    // Free Fire guilds have a guild NAME; members are not given a tag prefix,
    // so players who want one fold it into their own nickname instead.
    ff: { label: "Free Fire", kind: "guild" },
    // MLBB squads carry a shortname, but the only length rule we could find
    // describes a UTF-8 BYTE budget, not a character count, from a secondary
    // source. Not enough to publish a number against.
    ml: { label: "Mobile Legends", kind: "unknown" },
    fortnite: { label: "Fortnite", kind: "folded", nameRule: "fortnite" },
    // Valorant's Riot ID does end in #TAG, but that tagline is an account
    // discriminator, not a clan tag — you cannot share it with your team.
    valorant: {
      label: "Valorant", kind: "folded", nameRule: "valorant",
      note: "The #TAG in a Riot ID is an account discriminator, not a clan tag."
    },
    roblox: { label: "Roblox", kind: "folded", nameRule: "robloxDisplay" },
    coc: { label: "Clash of Clans", kind: "identifier" },
    clashroyale: { label: "Clash Royale", kind: "identifier" },
    // Discord has a dedicated tag: the Server Tag. Discord Help, "Server Tags"
    // (support.discord.com/hc/en-us/articles/31444248479639, updated
    // 2026-10-08, read 2026-10-08): a custom 4-character label paired with an
    // icon; a server owner or admin unlocks it with 3 Server Boosts and picks
    // the characters ("alphanumeric and certain special characters"; "certain
    // characters, spaces, and emojis are not supported"), badge and colour;
    // any member of the server may choose to show it on their profile, and it
    // then appears next to their name across Discord. Tags are not unique.
    // Discord does not list the special characters it accepts, so only length
    // and spaces are checked, and `plainPattern` marks the documented set so a
    // styled tag is flagged as unconfirmed rather than passed. `nameRule`
    // stays because a tag typed into a nickname still spends that budget.
    discord: {
      label: "Discord", kind: "dedicated",
      limit: 4, noSpace: true,
      plainPattern: /^[A-Za-z0-9]+$/,
      nameRule: "discord",
      summary: "its own tag, the Server Tag: up to 4 characters, letters, numbers and some special characters. Spaces and emojis are not supported.",
      note: "A server owner or admin unlocks it with 3 Server Boosts and chooses the tag, badge and colour. Each member decides whether to show it on their profile. Discord does not list which special characters it accepts (Discord Help, read October 8, 2026).",
      source: "Discord Help, Server Tags"
    }
  };

  /* Validate a clan tag against a game's TAG field.
     Returns { kind, label, ok, level, issues, limit, glyphs, ... } — level is
     "ok" | "warn" | "fail" | "n/a", where "n/a" means the question does not
     apply to that game (identifier/guild) or we have no sourced rule. */
  function analyzeTag(str, gameId) {
    const f = TAG_FIELDS[gameId];
    const tag = str || "";
    const chars = Array.from(tag);
    const out = {
      gameId: gameId, label: f ? f.label : "", kind: f ? f.kind : "unknown",
      glyphs: chars.length, issues: [], limit: null,
      cost: (f && f.cost) || null, note: (f && f.note) || null,
      source: (f && f.source) || null
    };
    if (!f || f.kind === "unknown" || f.kind === "identifier" || f.kind === "guild") {
      out.level = "n/a";
      out.ok = null;
      return out;
    }

    if (f.kind === "folded") {
      // No tag field: the tag is spent out of the display-name budget, so the
      // real question is how much of the name is left. analyze() owns that.
      const nameRule = RULES[f.nameRule];
      out.limit = nameRule ? nameRule.limit : null;
      out.level = "n/a";
      out.ok = null;
      return out;
    }

    // kind === "dedicated": a real, sourced ruleset.
    out.limit = f.limit || null;
    if (f.limit && chars.length > f.limit) out.issues.push("too-long");
    if (f.min && chars.length && chars.length < f.min) out.issues.push("too-short");
    if (f.noSpace && /\s/.test(tag)) out.issues.push("space");
    if (f.asciiPattern && tag && !f.asciiPattern.test(tag)) out.issues.push("charset");
    if (f.minAlnum) {
      const alnum = (tag.match(/[A-Za-z0-9]/g) || []).length;
      if (tag && alnum < f.minAlnum) out.issues.push("min-alnum");
    }
    out.level = out.issues.length ? "fail" : "ok";
    out.ok = !out.issues.length;
    // A field whose full charset is unpublished: letters and digits are the
    // documented set, anything else is unconfirmed (not refused).
    out.undocumented = !!(f.plainPattern && tag && !out.issues.length && !f.plainPattern.test(tag));
    return out;
  }

  /* How many characters are left for the player's own name once the tag is
     folded in. Only meaningful for kind:"folded" (and for anyone who prefixes
     a tag by hand). Returns null when we have no sourced name limit. */
  function tagBudget(composedTag, gameId, separator) {
    const f = TAG_FIELDS[gameId];
    const ruleId = (f && f.nameRule) || gameId;
    const rule = RULES[ruleId];
    if (!rule || !rule.limit) return null;
    const spent = Array.from(composedTag || "").length
      + Array.from(separator || "").length;
    return {
      label: rule.label, limit: rule.limit, spent: spent,
      left: rule.limit - spent, noSpace: !!rule.noSpace,
      asciiOnly: !!rule.asciiPattern
    };
  }

  /* ============================
     Character classification
     ============================ */

  // Symbols the mobile-game community uses at scale and that render
  // in Free Fire / PUBG / ML name fields on current clients.
  const SAFE_SYMBOLS =
    "꧁꧂꧅" + // ꧁ ꧂ ꧅ Javanese umbrellas
    "༺༻༼༽ྺྻ༒࿐" + // ༺ ༻ ༼ ༽ ྺ ྻ ༒ ࿐-family
    "ༀ࿓࿔" +
    "メ彡ツッシ〆乂亞亗" + // メ 彡 ツ ッ シ 〆 乂 亞 亗-family
    "亀龍鬼刀王星火雷神桜夜" + // common kanji accents
    "☠⚔†‡☭⛧" + // ☠ ⚔ † ‡
    "♛♚♕♔⛜⚜" + // ♛ ♚ ♕ ♔ ⚜
    "★☆✦✧✩✪✯✰✴✵✶✿❀❁❤♡♥♦♣♠" + // stars, florettes, hearts, suits
    "•◦∙⋆°˚。｡・" + // dots & interpuncts
    "『』【】「」〈〉《》｢｣" + // 『』【】「」〈〉《》
    "‹›«»❰❱❬❭❮❯" + // quotes/ornate brackets
    "™®©∞×÷✖❌" + // ™ ® © ∞ ×
    "☀☁☂☔⛱✈✻✼☘❤" + // ☀ ☁ ☂ ☔ ⛱ payung set
    // Invisible fillers. "Safe" here means "the field accepts the codepoint",
    // NOT "every game still accepts it" — a game can start rejecting one
    // without anything else changing. Per-game exceptions live in RULES'
    // `reportedBlocked` (see Free Fire and U+3164), which is checked before
    // this table so a name the game will refuse can't come back "safe".
    "᲼ㅤ​⠀" + // ㅤ U+3164 Hangul Filler, braille blank U+2800, ZWSP
    "■□▲△▼▽●○◆◇▀▄︻︼" + // geometry / ▄▀ / ︻︼ sniper art
    "一丶丿"; // stroke marks

  // Unicode ranges of the "styled letter" alphabets our generator emits.
  // These render almost everywhere modern, but are technically exotic —
  // we call them 'styled', count them fine, and only warn on truly
  // unknown characters.
  const STYLED_RANGES = [
    [0x1d400, 0x1d7ff], // Mathematical Alphanumeric Symbols (bold/italic/script/fraktur/…)
    [0x1d100, 0x1d1ff], // musical (rare accents)
    [0x2460, 0x24ff],   // enclosed alphanumerics
    [0x1f100, 0x1f1ff], // enclosed alphanumeric supplement
    [0xff00, 0xffef],   // full-width forms
    [0x1e00, 0x1eff],   // latin extended additional (Vietnamese!)
    [0x0100, 0x024f],   // latin extended A/B
    [0xa720, 0xa7ff],   // latin extended-D (small-cap ꜱ, ꜰ, etc. — already
                         // used in several pages' ready-made name lists, e.g. ꜱɴɪᴘᴇʀ)
    [0x0400, 0x04ff],   // Cyrillic (renders everywhere; display-name fields accept it)
    [0x0250, 0x02af],   // IPA (small caps live here)
    [0x1d00, 0x1d7f],   // phonetic extensions (small caps)
    [0x02b0, 0x02ff],   // spacing modifiers (superscripts)
    [0x1d2c, 0x1d6a],   // superscript letters
    [0x2070, 0x209f],   // super/subscripts
    [0x0300, 0x036f],   // combining diacritics (zalgo-lite accents)
    [0x3040, 0x30ff],   // hiragana + katakana
    [0x0e00, 0x0e7f],   // Thai
    [0x0600, 0x06ff]    // Arabic
  ];

  function isAsciiWord(cp) {
    return (
      (cp >= 0x30 && cp <= 0x39) ||
      (cp >= 0x41 && cp <= 0x5a) ||
      (cp >= 0x61 && cp <= 0x7a) ||
      cp === 0x5f || cp === 0x2e || cp === 0x2d || cp === 0x27
    );
  }

  function inStyledRanges(cp) {
    for (let i = 0; i < STYLED_RANGES.length; i++) {
      if (cp >= STYLED_RANGES[i][0] && cp <= STYLED_RANGES[i][1]) return true;
    }
    return false;
  }

  function classifyChar(ch) {
    const cp = ch.codePointAt(0);
    if (cp === 0x20) return "space";
    if (isAsciiWord(cp)) return "ascii";
    if (SAFE_SYMBOLS.indexOf(ch) !== -1) return "safe";
    if (inStyledRanges(cp)) return "styled";
    // Emoji presentation & pictographs: widely supported in FF/PUBG,
    // but count double and can be blocked by stricter games.
    if (cp >= 0x1f000 && cp <= 0x1faff) return "emoji";
    if (cp >= 0x2190 && cp <= 0x2bff) return "safe"; // arrows/misc symbols block
    return "unknown";
  }

  /* Which characters of a name count toward the board's per-character tally.
     Decoration only, never the player's letters: a tally of "𝐒 refused 4
     times" says nothing, and a styled letter is just a letter in another font
     (𝐒𝐚𝐧𝐳 is "Sanz" in four code points). Kept: symbols
     that are not letters or digits even after NFKC folding (so ⓢ and Ｓ stay
     out), plus anything in SAFE_SYMBOLS, the site's own decoration palette,
     which is how the letter-class blanks and accents players actually ask
     about (ㅤ U+3164, 亗, メ) get in. Returned as hex code points, first eight
     distinct, in order of appearance. Without Unicode property escapes the
     answer is empty rather than unfiltered. */
  let letterLike = null;
  try { letterLike = new RegExp("[\\p{L}\\p{N}]", "u"); } catch (e) { letterLike = null; }

  /* A letter, combining mark or digit in any script. Read only for a rule with
     `anyScript` (a field whose own help page allows non-Latin letters), where
     such a character is the player's name rather than an unknown. Without
     Unicode property escapes it answers false, which keeps the older, stricter
     verdict rather than guessing. */
  let anyScriptLetter = null;
  try { anyScriptLetter = new RegExp("^[\\p{L}\\p{M}\\p{N}]$", "u"); } catch (e) { anyScriptLetter = null; }
  function isAnyScriptLetter(ch) {
    return !!(anyScriptLetter && anyScriptLetter.test(ch));
  }
  /* A Thai, kana or Han letter or mark: the player's own name, which draws
     without a box warning and counts 1 where symbols count 2. Only for a rule
     that is not `strict`, so a game's doubts about non-Latin names stand. How
     Free Fire counts these scripts is unsourced. SAFE_SYMBOLS (メ, ツ, 王) are
     matched first and stay decoration, and classifyChar is unchanged because
     script.js reads it. */
  let nativeLetter = null;
  try {
    nativeLetter = new RegExp("^(?=[\\p{L}\\p{M}\\p{N}])[\\u0E00-\\u0E7F\\u3005\\u3040-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\u{20000}-\\u{3FFFF}]$", "u");
  } catch (e) { nativeLetter = null; }

  // classifyChar as one game's rule reads it: the player's own letters are
  // "ascii" (plain) where the field allows every script, or for the native
  // letters above.
  function classForRule(ch, rule) {
    const cls = classifyChar(ch);
    if (cls === "unknown" && rule.anyScript && isAnyScriptLetter(ch)) return "ascii";
    if ((cls === "unknown" || cls === "styled") && !rule.strict && nativeLetter && nativeLetter.test(ch)) return "ascii";
    return cls;
  }

  function outcomeSymbols(str) {
    if (!letterLike) return [];
    const out = [];
    Array.from(str || "").forEach(function (ch) {
      const cls = classifyChar(ch);
      if (cls === "ascii" || cls === "space" || cls === "styled") return;
      const palette = SAFE_SYMBOLS.indexOf(ch) !== -1;
      if (!palette && (letterLike.test(ch) || letterLike.test(ch.normalize("NFKC")))) return;
      const hex = ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
      if (out.indexOf(hex) === -1) out.push(hex);
    });
    return out.slice(0, 8);
  }

  // Grapheme-cluster split (a zalgo-style base+combining-marks stack reads
  // as one glyph, not N). Display-only — analyze()'s counting below stays on
  // Array.from codepoints, since the per-game limit math is already
  // calibrated against that and must not shift underneath existing pages.
  const graphemeSeg =
    typeof Intl !== "undefined" && Intl.Segmenter
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
      : null;
  function graphemes(str) {
    return graphemeSeg ? Array.from(graphemeSeg.segment(str), function (s) { return s.segment; }) : Array.from(str);
  }

  // Per-glyph survival verdict for the compatibility panel: will this
  // specific character clear the target game's field, or is it likely to
  // get boxed/stripped/rejected? Reuses the exact same classification and
  // per-game flags analyze() already uses — no separate platform-support
  // data set, so it never asserts anything beyond what this file already
  // encodes about a game's charset policy.
  function charVerdict(ch, rule) {
    const pattern = rule.charPattern || rule.asciiPattern;
    if (pattern) return pattern.test(ch) ? "pass" : "reject";
    if (ch === " ") return rule.noSpace ? "reject" : "pass";
    // ch may be a multi-codepoint grapheme (base + combining marks) — classify
    // by its first codepoint, same base that carries the visible glyph.
    const base = Array.from(ch)[0] || ch;
    // Checked before SAFE_SYMBOLS: a character can be structurally valid and
    // still be refused by one specific game. Warn rather than fail — the
    // reports are consistent but we have no in-game confirmation, and saying
    // "this may be refused" is the honest claim. Saying nothing is not: a
    // rename is paid, so a false all-clear costs the player real money.
    if (rule.reportedBlocked && rule.reportedBlocked.indexOf(base) !== -1) return "warn";
    const cls = classForRule(base, rule);
    if (cls === "ascii" || cls === "space") return "pass";
    if (cls === "unknown") return "warn"; // may render as a box, client-dependent
    // safe / styled / emoji: fine almost everywhere, but strict-mode games
    // (Fortnite, Valorant) are known to strip decorative Unicode from names.
    return rule.strict ? "warn" : "pass";
  }

  /* The English reason initChecker shows on an English page that has no text
     of its own for a code. Only the codes that fail a name, plus Xbox's
     "unique-required", get one: a failure with no reason is the defect, and
     the warning codes already carry a page string everywhere they can fire.
     The two username warnings added with sourced rules ("phone-like",
     "blocked-word") get one as well: no page string exists for them, and each
     sentence says only what the platform's own page says.
     Username fields only. Their rules come from the platform's own validator
     or help page; a display-name rule such as Free Fire's or PUBG's no-space
     has no published source, and a sentence stating it as fact would be new
     advice nobody has verified, so those stay as their pages wrote them. */
  function defaultReason(code, rule) {
    if (!rule || rule.field !== "username") return "";
    const game = rule.label;
    switch (code) {
      case "over-limit": return "Too long for " + game + ".";
      case "too-short": return "Too short for " + game + ": at least " + rule.min + " characters.";
      case "space": return game + " does not accept a plain space in this name.";
      case "underscore": return game + " allows one underscore at most, and not at the start or end.";
      case "separator": return game + " allows only one of - _ or . in the whole name.";
      case "digits-only": return game + " does not accept a name made only of numbers.";
      case "phone-like": return game + " does not allow a phone number in the name, so a long run of digits may be refused.";
      case "blocked-word": return game + " may refuse a name with a word such as bank, government, police or verified.";
      case "charset": return rule.charsetNote || (game + " does not accept one or more of these characters.");
      case "unique-required": return rule.uniqueNote || "";
      default: return "";
    }
  }

  /* ============================
     analyze(str, gameId) → report
     ============================ */
  function analyze(str, gameId) {
    const rule = RULES[gameId];
    if (!rule) {
      // An unknown id must not borrow another game's rule: a rename is paid, so
      // a verdict from the wrong game is a false all-clear. Say "unknown".
      const n = Array.from(str || "").length;
      return {
        game: gameId, rule: null, glyphs: n, effective: n, utf16: (str || "").length, utf8: 0, limit: 0,
        counts: { plain: 0, safe: 0, styled: 0, emoji: 0, unknown: 0, spaces: 0 },
        badChars: [], perChar: [], issues: ["unknown-game"], level: "unknown"
      };
    }
    const chars = Array.from(str || "");
    let weightedLen = 0;
    let plain = 0, safe = 0, styled = 0, emoji = 0, unknown = 0, spaces = 0;
    const badChars = [];

    chars.forEach(function (ch) {
      const cls = classForRule(ch, rule);
      if (cls === "ascii") { plain++; weightedLen += 1; }
      else if (cls === "space") { spaces++; weightedLen += 1; }
      else { // safe / styled / emoji / unknown all count double where weighted
        if (cls === "safe") safe++;
        else if (cls === "styled") styled++;
        else if (cls === "emoji") emoji++;
        else { unknown++; if (badChars.indexOf(ch) === -1) badChars.push(ch); }
        weightedLen += rule.weighted ? 2 : 1;
      }
    });

    // A field that counts rendered characters (Xbox) does not count a
    // combining diacritic as one; every other rule counts codepoints.
    const glyphs = rule.uncountedMarks
      ? chars.filter(function (ch) { return !rule.uncountedMarks.test(ch); }).length
      : chars.length;
    const effective = rule.weighted ? weightedLen : glyphs;
    // JS strings are UTF-16, so str.length IS the code-unit count. Returned for
    // callers; never fed into `effective`.
    const utf16 = (str || "").length;
    // UTF-8 byte length: the count the PUBG and Mobile Legends player reports
    // fit (see RULES.pubg). Only used by weightUncertain.
    const utf8 = typeof TextEncoder !== "undefined"
      ? new TextEncoder().encode(str || "").length
      : unescape(encodeURIComponent(str || "")).length;
    const issues = [];

    // A two-tier field (Xbox): the guaranteed limit applies unless the name is
    // past it AND written only in the script the longer tier allows. Every
    // other rule has one limit, so `limit` is rule.limit for them.
    let limit = rule.limit;
    let uniqueRequired = false;
    if (rule.suffixLimit) {
      limit = rule.suffixLimit;
      if (glyphs > rule.suffixLimit && rule.longPattern && rule.longPattern.test(str)) {
        limit = rule.limit;
        uniqueRequired = glyphs <= rule.limit;
      }
    }

    if (!glyphs) issues.push("empty");
    if (glyphs && rule.min && glyphs < rule.min) issues.push("too-short");
    if (limit && effective > limit) issues.push("over-limit");
    if (uniqueRequired) issues.push("unique-required");
    if (rule.noSpace && spaces > 0) issues.push("space");
    if (rule.asciiPattern && glyphs && !rule.asciiPattern.test(str)) issues.push("charset");
    if (rule.singleUnderscore && glyphs) {
      const u = str.split("_").length - 1;
      if (u > 1 || /^_|_$/.test(str)) issues.push("underscore");
    }
    if (rule.oneSeparator && glyphs && (str.match(rule.oneSeparator) || []).length > 1) issues.push("separator");
    if (rule.notDigitsOnly && glyphs && /^[0-9]+$/.test(str)) issues.push("digits-only");
    if (rule.digitRunWarn && new RegExp("[0-9]{" + rule.digitRunWarn + ",}").test(str || "")) issues.push("phone-like");
    if (rule.blockedWords && glyphs) {
      const low = String(str).toLowerCase();
      if (rule.blockedWords.some(function (w) { return low.indexOf(w) !== -1; })) issues.push("blocked-word");
    }
    // Fits counting glyphs, would not fit counting UTF-8 bytes. We cannot say
    // which the game does, so we say exactly that rather than picking one.
    if (rule.weightUncertain && rule.limit && effective <= rule.limit && utf8 > rule.limit) {
      issues.push("weight-uncertain");
    }
    if (!rule.asciiPattern && unknown > 0) issues.push("unknown-chars");
    if (rule.strict && (safe + styled + emoji + unknown) > 0) issues.push("strict-symbols");
    if (rule.reportedBlocked && graphemes(str || "").some(function (ch) {
      return rule.reportedBlocked.indexOf(Array.from(ch)[0] || ch) !== -1;
    })) issues.push("reported-blocked");

    // Level: fail = the game will reject it; warn = may render as boxes
    // or be rejected on some clients; ok = clears every structural rule.
    let level = "ok";
    if (
      issues.indexOf("over-limit") !== -1 ||
      issues.indexOf("charset") !== -1 ||
      issues.indexOf("underscore") !== -1 ||
      issues.indexOf("separator") !== -1 ||
      issues.indexOf("digits-only") !== -1 ||
      issues.indexOf("space") !== -1 ||
      issues.indexOf("too-short") !== -1
    ) level = "fail";
    else if (
      issues.indexOf("unknown-chars") !== -1 ||
      issues.indexOf("strict-symbols") !== -1 ||
      issues.indexOf("reported-blocked") !== -1 ||
      issues.indexOf("weight-uncertain") !== -1 ||
      issues.indexOf("phone-like") !== -1 ||
      issues.indexOf("blocked-word") !== -1 ||
      issues.indexOf("unique-required") !== -1
    ) level = "warn";
    if (issues.indexOf("empty") !== -1) level = "empty";

    // Per-glyph breakdown for the compatibility panel — grapheme clusters,
    // not codepoints, so a combining-mark stack reads as one tile.
    const perChar = graphemes(str || "").map(function (ch) {
      return { ch: ch, verdict: charVerdict(ch, rule) };
    });

    return {
      game: gameId,
      rule: rule,
      glyphs: glyphs,
      effective: effective,
      utf16: utf16,
      utf8: utf8,
      limit: limit || 0,
      counts: { plain: plain, safe: safe, styled: styled, emoji: emoji, unknown: unknown, spaces: spaces },
      badChars: badChars,
      perChar: perChar,
      issues: issues,
      level: level
    };
  }

  /* ============================
     Checker UI
     config = {
       mount:   element id to render into
       games:   [gameId, …] shown as tabs (first = active)
       inputId: optional main generator input to mirror until the user
                pastes/types into the checker box directly
       text: {
         inputLabel, placeholder, counterOver,
         ok, warn, fail, empty,               // badge labels
         issue: { 'over-limit': …, space: …, charset: …, underscore: …,
                  'unknown-chars': …, 'strict-symbols': …, 'too-short': …,
                  'weight-uncertain': …, 'unique-required': … },
                  // a missing failure reason falls back to defaultReason()
                  // on an English page only
         weightNote,                           // e.g. "symbols count as 2"
         outcome: {                            // optional; omit = no reporter
           ask, publicNote,                    // "{game}" becomes the rule label
           accepted, refused, boxes,
           reasonAsk, reasons: { key: label }, // asked after "refused"
           sending, thanks,
           errors: { link, rate_limited, generic, … }  // API error code -> text
         }                                     // needs js/gamename/name-reports.js
       }
     }
     ============================ */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function initChecker(config) {
    const cfg = config || {};
    const mount = document.getElementById(cfg.mount);
    if (!mount) return;

    const text = cfg.text || {};
    // A page supplies its own translated issue strings. `reported-blocked` is
    // newer than most pages' config blocks, so it falls back to English rather
    // than rendering nothing — an untranslated warning still tells the player
    // their rename may fail, which silence does not. Pages should override it.
    const issueText = Object.assign(
      { "reported-blocked": "Players report this game no longer accepts one of these characters — try another if the rename is refused." },
      text.issue || {}
    );
    // A failure must say why. Several English pages offer a game whose rule
    // can fail on a code they carry no text for, so the badge read "rejected"
    // with nothing under it. On an English page, fall back to a plain English
    // reason built from the rule. A page in another language is left exactly
    // as it was: an English sentence there is a defect of its own, and those
    // strings need the page's own translation.
    const pageLang = (typeof document !== "undefined" && document.documentElement && document.documentElement.lang || "").toLowerCase();
    const englishPage = !pageLang || pageLang === "en" || pageLang.indexOf("en-") === 0;
    function reasonFor(code, rule) {
      if (issueText[code]) return issueText[code];
      if (!englishPage) return "";
      return defaultReason(code, rule);
    }
    const games = (cfg.games || ["ff"]).filter(function (g) { return RULES[g]; });
    if (!games.length) return;

    // A rule's label can carry an English word ("Roblox (username)"); a page in
    // another language overrides it with text.gameLabels.<gameId>.
    const gameLabel = function (g) { return (text.gameLabels || {})[g] || RULES[g].label; };

    const state = { game: games[0], dirty: false, lastLevel: null, typed: false, touched: false };

    mount.innerHTML = "";
    mount.classList.add("gr-checker");

    // Game tabs (only when more than one game is offered)
    let tabsWrap = null;
    if (games.length > 1) {
      tabsWrap = el("div", "gr-tabs");
      games.forEach(function (g) {
        const tab = el("button", "gr-tab", gameLabel(g));
        tab.type = "button";
        tab.setAttribute("data-game", g);
        tabsWrap.appendChild(tab);
      });
      tabsWrap.addEventListener("click", function (e) {
        const tab = e.target.closest(".gr-tab");
        if (!tab) return;
        // Count the verdict the player is leaving before the game changes.
        countVerdict();
        state.game = tab.getAttribute("data-game");
        // Same name against a different game's rules is a genuinely new check
        // (a name that fits Discord's 32 may fail Free Fire's weighted 12), so
        // clear the last verdict rather than suppressing the event as a repeat.
        state.lastLevel = null;
        render();
      });
      mount.appendChild(tabsWrap);
    }

    if (text.inputLabel) mount.appendChild(el("div", "gr-label", text.inputLabel));

    const box = document.createElement("input");
    box.type = "text";
    box.className = "gr-input";
    box.placeholder = text.placeholder || "";
    box.setAttribute("aria-label", text.inputLabel || text.placeholder || "Name to check");
    mount.appendChild(box);

    const meta = el("div", "gr-meta");
    const badge = el("span", "gr-badge");
    const count = el("span", "gr-count");
    meta.appendChild(badge);
    meta.appendChild(count);
    mount.appendChild(meta);

    const notes = el("ul", "gr-notes");
    mount.appendChild(notes);

    const charRow = el("div", "gr-chars");
    mount.appendChild(charRow);

    // In-game outcome reporter (opt-in: only a page that passes text.outcome
    // AND loads js/gamename/name-reports.js gets it, so its strings are always
    // the page's own language). No game we cover publishes the full list of
    // characters its name field takes, so this asks the one party who finds
    // out: the player who just tried. The answer goes on the page's public
    // board (UltraTextGen.nameReports), where every later player can read it.
    // Both answers are asked for, because refusals alone have no denominator,
    // and because "it went through" on a name this checker failed is what
    // proves a rule here too strict. The question appears only once the board
    // has answered that it is switched on.
    const reports = ns.nameReports || null;
    const outcomeText = (text.outcome && reports) ? text.outcome : null;
    const outcomeBox = outcomeText ? el("div", "gr-outcome") : null;
    const outcomeState = { name: null, game: null, step: "ask", available: {}, error: "" };
    const reported = {};
    if (outcomeBox) {
      outcomeBox.setAttribute("aria-live", "polite");
      mount.appendChild(outcomeBox);
    }

    // Mirror the main generator input until the user touches the checker, so
    // the counter feels live without any extra step. We mirror the *flaired*
    // text (name + selected decoration) when script.js exposes it, so the count
    // reflects exactly what the player will paste — e.g. a ꧁༒…༒꧂ frame that
    // pushes a "fits" name over the limit shows up here. Falls back to the raw
    // value on pages without the generator bridge.
    const mainInput = cfg.inputId ? document.getElementById(cfg.inputId) : null;
    function mirrorSource() {
      if (ns.flairedMainInput) return ns.flairedMainInput() || "";
      return (mainInput ? mainInput.value : "") || "";
    }
    if (mainInput) {
      mainInput.addEventListener("input", function () {
        state.touched = true;
        state.typed = true;
        if (!state.dirty) { box.value = mirrorSource(); render(); }
      });
      // The selected flair changed in the generator — re-mirror so the badge
      // and counter track the decorated name, not just the typed base.
      document.addEventListener("utg:flairchange", function () {
        state.touched = true;
        if (!state.dirty) { box.value = mirrorSource(); render(); }
      });
      box.value = mirrorSource();
    }
    box.addEventListener("input", function () { state.dirty = true; state.touched = true; state.typed = true; render(); });

    function render() {
      const report = analyze(box.value, state.game);
      const rule = report.rule;

      if (tabsWrap) {
        tabsWrap.querySelectorAll(".gr-tab").forEach(function (tab) {
          tab.classList.toggle("active", tab.getAttribute("data-game") === state.game);
        });
      }

      // Badge
      badge.className = "gr-badge gr-badge-" + report.level;
      badge.textContent =
        report.level === "ok" ? (text.ok || "Looks safe") :
        report.level === "warn" ? (text.warn || "May show boxes") :
        report.level === "fail" ? (text.fail || "Will be rejected") :
        (text.empty || "");

      // Counter — weighted games show the effective count.
      if (report.limit) {
        count.textContent = report.effective + " / " + report.limit;
        count.classList.toggle("is-over", report.effective > report.limit);
      } else {
        count.textContent = String(report.glyphs);
      }

      // Notes
      notes.innerHTML = "";
      if (rule.weighted && text.weightNote && report.glyphs) {
        notes.appendChild(el("li", "gr-note", text.weightNote));
      }
      report.issues.forEach(function (code) {
        if (code === "empty") return;
        let msg = reasonFor(code, rule);
        if (!msg) return;
        if (code === "unknown-chars" && report.badChars.length) {
          msg += " " + report.badChars.slice(0, 6).join(" ");
        }
        notes.appendChild(el("li", "gr-note gr-note-" + code, msg));
      });

      // Per-glyph compatibility panel — only the characters worth a second
      // look (pass is the silent default), capped so a long decorated name
      // doesn't produce a wall of tiles on mobile.
      charRow.innerHTML = "";
      const flagged = report.perChar.filter(function (p) { return p.verdict !== "pass"; }).slice(0, 16);
      if (flagged.length) {
        charRow.appendChild(el("span", "gr-chars-label", text.charsToWatch || "Check these characters:"));
        flagged.forEach(function (p) {
          const cp = "U+" + p.ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
          const tile = el("span", "gr-char gr-char-" + p.verdict, p.ch);
          tile.title = cp;
          charRow.appendChild(tile);
        });
      }

      reportVerdict(report);
      renderOutcome(report);
    }

    function outcomeButton(label, value, onClick) {
      const btn = el("button", "gr-outcome-btn", label);
      btn.type = "button";
      btn.setAttribute("data-outcome", value);
      btn.addEventListener("click", onClick);
      return btn;
    }

    function renderOutcome(report) {
      if (!outcomeBox) return;
      const name = box.value;
      if (name !== outcomeState.name || state.game !== outcomeState.game) {
        outcomeState.name = name;
        outcomeState.game = state.game;
        outcomeState.step = reported[state.game + "\u0000" + name] ? "done" : "ask";
      }
      outcomeBox.innerHTML = "";
      // Hidden until the player has typed or picked something: the generator
      // arrives pre-filled with a sample name nobody has tried in a game.
      outcomeBox.hidden = report.level === "empty" || !state.touched;
      if (outcomeBox.hidden) return;
      // ...and until the board says it is switched on. One request per page
      // view at most, made only by someone who typed a name.
      const gameId = state.game;
      if (outcomeState.available[gameId] !== true) {
        outcomeBox.hidden = true;
        if (outcomeState.available[gameId] === undefined) {
          outcomeState.available[gameId] = "pending";
          reports.available(gameId).then(function (ok) {
            outcomeState.available[gameId] = ok;
            if (ok) renderOutcome(analyze(box.value, state.game));
          });
        }
        return;
      }
      const game = gameLabel(state.game);
      const fill = function (s) { return String(s || "").replace("{game}", game); };

      if (outcomeState.step === "done") {
        outcomeBox.appendChild(el("p", "gr-outcome-thanks", fill(outcomeText.thanks)));
        return;
      }
      if (outcomeState.step === "sending") {
        outcomeBox.appendChild(el("p", "gr-outcome-thanks", fill(outcomeText.sending || "…")));
        return;
      }
      if (outcomeState.step === "error") {
        outcomeBox.appendChild(el("p", "gr-outcome-error", fill(outcomeState.error)));
        return;
      }
      if (outcomeState.step === "reason") {
        outcomeBox.appendChild(el("span", "gr-outcome-ask", fill(outcomeText.reasonAsk)));
        const reasons = outcomeText.reasons || {};
        Object.keys(reasons).forEach(function (key) {
          outcomeBox.appendChild(outcomeButton(reasons[key], key, function () {
            sendOutcome(report, "refused", key);
          }));
        });
        return;
      }
      outcomeBox.appendChild(el("span", "gr-outcome-ask", fill(outcomeText.ask)));
      if (outcomeText.publicNote) outcomeBox.appendChild(el("span", "gr-outcome-note", fill(outcomeText.publicNote)));
      outcomeBox.appendChild(outcomeButton(outcomeText.accepted, "accepted", function () {
        sendOutcome(report, "accepted", null);
      }));
      outcomeBox.appendChild(outcomeButton(outcomeText.refused, "refused", function () {
        outcomeState.step = "reason";
        renderOutcome(analyze(box.value, state.game));
      }));
      if (outcomeText.boxes) {
        outcomeBox.appendChild(outcomeButton(outcomeText.boxes, "boxes", function () {
          sendOutcome(report, "boxes", null);
        }));
      }
    }

    /* Post the answer to the public board. The name is posted as typed,
       because the board exists to show other players which names did not
       work; the reporter says so before anyone answers (outcomeText.publicNote).
       `symbols` is the decoration-only subset (outcomeSymbols) the board
       tallies per character. The API refuses anything that looks like a
       link, so a refusal here is shown to the player rather than swallowed. */
    function sendOutcome(report, outcome, reason) {
      const name = box.value;
      const key = state.game + "\u0000" + name;
      if (reported[key]) return;
      reported[key] = true;
      outcomeState.step = "sending";
      renderOutcome(report);
      reports.submit({
        game: state.game,
        name: name,
        outcome: outcome,
        reason: reason,
        verdict: report.level,
        symbols: outcomeSymbols(name)
      }).then(function (res) {
        if (box.value !== name) return; // the player has moved on to another name
        if (res && res.ok) {
          outcomeState.step = "done";
        } else {
          const errors = outcomeText.errors || {};
          outcomeState.step = "error";
          outcomeState.error = errors[res && res.error] || errors.generic || "";
          if (!res || res.error === "network" || res.error === "rate_limited") delete reported[key];
        }
        renderOutcome(analyze(box.value, state.game));
      });
    }

    /* Completion event: one row for the verdict the player stopped on.
       render() runs on every keystroke, so counting each change counted typing:
       Mobile Legends and Fortnite read "rejected" at the first letter of a name
       that ends up fine. And the sample name a generator is pre-filled with is
       nobody's check: recording its "ok" at load kept a typed name that was
       also "ok" from being counted at all. So a verdict counts only after the
       player has typed, once they pause, and only when its level differs from
       the last one counted. The empty state is never reported.

       What this is for: it says whether the checker is used and what it
       answers. `verdict` is the answer the user got; `over_limit` separates
       "too long" from "unsupported characters", which are different product
       failures with different fixes. */
    const VERDICT_SETTLE_MS = 1500;
    let settleTimer = null;
    let waiting = null;

    function reportVerdict(report) {
      // A newer render replaces whatever was still waiting to be counted.
      clearTimeout(settleTimer);
      waiting = null;
      const level = report.level;
      if (!state.typed || !level || level === "empty" || level === state.lastLevel) return;
      waiting = {
        game: state.game,
        level: level,
        overLimit: !!(report.limit && report.effective > report.limit)
      };
      settleTimer = setTimeout(countVerdict, VERDICT_SETTLE_MS);
    }

    function countVerdict() {
      clearTimeout(settleTimer);
      if (!waiting) return;
      state.lastLevel = waiting.level;
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "name_check",
        check_game: waiting.game,
        check_verdict: waiting.level,
        check_over_limit: waiting.overLimit
      });
      waiting = null;
    }

    // A player who types a name and goes straight to the game still counts.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") countVerdict();
    });

    render();
  }

  ns.gameRules = {
    RULES: RULES,
    TAG_FIELDS: TAG_FIELDS,
    analyze: analyze,
    analyzeTag: analyzeTag,
    tagBudget: tagBudget,
    initChecker: initChecker,
    classifyChar: classifyChar,
    outcomeSymbols: outcomeSymbols,
    graphemes: graphemes,
    charVerdict: charVerdict,
    defaultReason: defaultReason
  };
})();
