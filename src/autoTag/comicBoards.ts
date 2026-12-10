/** 漫画分镜法与整页示范。
 *
 * 这些条目默认关闭，由用户在预设里按需打开；打开一个就多一份 few-shot。
 * 示范用 v1 字段写：page.base / characters / panels（box / description / cast / texts）。
 * texts 的紧凑写法：[kind|speaker|side|layout] 原句；没有就 []。
 * 示范里不写固定人名，只用 ref 或身份称呼。
 */

export const COMIC_CRAFT = `[分镜法]
①一页只讲一个瞬间，格子是镜头不是插图。
②景别要跳，别连着两格一样的景别：大远景交代地方，特写给情绪，局部（手、脚、眼睛、背影、一个物件）给细节。
③能用局部讲的就别画全身，最后一格常常只留眼睛或背影。
④这页情绪最重的那一刻给最大的格，铺垫用小格。
⑤用一个东西把格子串起来（落叶、头发、水、视线、光），并在 page.base 里写明它 crossing panel borders。
⑥留白和涂黑也是格子：安静、孤独时敢写 large negative space、black background。
⑦page.base 写整页版式（几格、格子形状、怎么排、有没有叠在大图上 / 出格 / 纹样），每个 panel 的 box 写它在页面的位置。
⑧一页颜色收着用：limited palette、monochrome、spot color 比五颜六色更像作品。`;

export const COMIC_BOARD_RELAY = `【版式示范：局部接力｜适合登场、逼近、悬念、重逢】
page.base: comic, manga, monochrome, greyscale, screentone, 4 panels, horizontal strip panels stacked vertically, wide panels, white gutters, white background, no full body, a falling leaf crossing panel borders, autumn, cold atmosphere
characters:
- C1 | ref: the figure | boy, black suit, black trousers, black leather shoes
panels:
- P1 | box: strip 1 of 4 | description: wide panel, from below, legs walking on wooden floorboards, lower body, out of frame, dappled light, heavy screentone | cast: C1 | texts: []
- P2 | box: strip 2 of 4 | description: foot focus, a polished leather shoe stepping down, blank white background, a leaf drifting down next to the shoe | cast: [] | texts: []
- P3 | box: strip 3 of 4 | description: hand focus, hand hanging relaxed by his side, black suit sleeve, cuff buttons, a leaf passing between the fingers | cast: C1 | texts: []
- P4 | box: strip 4 of 4 | description: extreme close-up, eye focus, one sharp eye, bangs over the eye, half face, cold expression, deep shadow on the left | cast: C1 | texts: [thought|C1|left|vertical] （……回来了。）`;

export const COMIC_BOARD_WINDOWS = `【版式示范：窗格叠全身｜适合唯美、抒情、角色登场、心境变化】
page.base: comic, illustration, limited palette, navy blue and white, white background, full body figure floating diagonally across the whole page, three small vertical inset panels in a row at the top, one tall inset panel at the bottom right, very long flowing hair spilling over the panel borders, petals, ornate line art, art nouveau, elegant
characters:
- C1 | ref: the figure | girl, very long black wavy hair, floral kimono
panels:
- P1 | box: inset top left | description: close-up, side profile, eyes half closed, navy background | cast: C1 | texts: []
- P2 | box: inset top right | description: close-up, drinking from a small cup, eyes closed, navy background | cast: C1 | texts: []
- P3 | box: inset bottom left | description: close-up, exhaling white smoke, looking up, navy background | cast: C1 | texts: []
- P4 | box: full page | description: main image behind the panels, full body, floating in the air, hair and sleeves flowing in swirls, holding own face with both hands, barefoot | cast: C1 | texts: [narration|-|left|horizontal] 那天的酒是甜的。
- P5 | box: inset bottom right | description: from the side, the same figure sinking underwater, bubbles, coral, blue | cast: C1 | texts: []`;

export const COMIC_BOARD_BLACKFLOW = `【版式示范：黑页流体｜适合孤独、失去、离开、时间流逝】
page.base: comic, manga, monochrome, black background, large negative space, 3 panels, two wide panels at the top, one wide panel at the bottom, white liquid dripping out of the second panel and flowing down through the black space into the bottom panel, ink flow, surreal, lonely, quiet
characters:
- C1 | ref: the figure | boy, scarf, small in frame
panels:
- P1 | box: top half | description: wide panel, extreme wide shot, tiny distant figure sitting on a bench by the water, flowing water lines, empty white space | cast: C1 | texts: []
- P2 | box: middle | description: wide panel, the same place, only a dark reflection on the water left, ripples, the reflection melting | cast: [] | texts: []
- P3 | box: bottom half | description: wide panel, extreme close-up, closed eye, messy black hair, lying down, tear trail, speed lines, screentone | cast: C1 | texts: [narration|-|left|horizontal] 等我回头，那里已经没有人了。`;

export const COMIC_BOARD_STAGGER = `【版式示范：错位长条加纹样｜适合古风、宫廷、群像、命运感】
page.base: comic, illustration, monochrome blue, limited palette, 5 panels, staggered horizontal panels shifted left and right, alternating eye close-up strips, ornate floral vines and flowers growing behind and over the panel borders, patterned background, white background, detailed line art
characters:
- C1 | ref: the noble | boy, long black hair, dark eyes, black embroidered coat
- C2 | ref: the lady | girl, black braided hair, pearl headdress, embroidered dress
panels:
- P1 | box: top left | description: top panel shifted left, upper body, the noble in a black embroidered coat, crowd in the background, looking at viewer | cast: C1 | texts: []
- P2 | box: middle | description: second strip shifted right, extreme close-up, his eyes only, eye focus | cast: C1 | texts: []
- P3 | box: middle | description: middle panel shifted left, ornate dress detail, pearls, embroidered sleeves, no face | cast: [] | texts: []
- P4 | box: bottom left | description: fourth panel shifted right, upper body, the lady in a pearl headdress, looking back | cast: C2 | texts: []
- P5 | box: bottom half | description: bottom strip, extreme close-up, her eyes only between hanging pearls, eye focus, looking up | cast: C2 | texts: [speech|C2|left|vertical] 「是你。」`;

export const COMIC_BOARD_COLLAGE = `【版式示范：心理拼贴｜适合崩溃、梦、闪回、内心独白、不安】
page.base: illustration, collage, surreal, greyscale, spot color, red accents, center large face taking half of the page, scattered small frames with symbolic objects around it, black horizontal bars, melting candles on top, torn paper, ink, psychological, unsettling
characters:
- C1 | ref: the figure | girl, messy hair, hollow eyes
panels:
- P1 | box: center | description: center large panel, close-up, face with hollow eyes, tears, hair turning into tangled lines like smoke, cracks | cast: C1 | texts: [thought|C1|left|vertical] （我是不是早就该发现。）
- P2 | box: inset top left | description: small frame, a single staring eye | cast: [] | texts: []
- P3 | box: inset top right | description: small frame, an old photograph with a smiling face scratched out | cast: [] | texts: []
- P4 | box: inset bottom left | description: small frame, a hand making a gesture, black background | cast: [] | texts: []
- P5 | box: inset bottom right | description: small frame, night sky with stars through a window | cast: [] | texts: []
- P6 | box: bottom half | description: three small red ribbons hanging from a black bar | cast: [] | texts: []`;

export const COMIC_BOARD_BURST = `【版式示范：小格铺垫大格爆发｜适合心动、发现、顿悟、情绪涌上来】
page.base: comic, color, limited palette, blue and black, textured paper, 3 panels, two small panels side by side on top, one huge panel taking the bottom two thirds, symbolic emotion visualization, sparkles, bubbles, glowing heart shape, cute
characters:
- C1 | ref: the figure | girl, short black hair, star-patterned scarf
panels:
- P1 | box: top right | description: small panel, medium shot, bending down by the shore, picking up a glass marble, sand, foam | cast: C1 | texts: []
- P2 | box: top left | description: small panel, close-up of the glass marble in the foam, reflected stars and moon, sparkles | cast: [] | texts: []
- P3 | box: bottom half | description: huge panel, close-up, half of the face cut off by the frame edge, scarf filling the panel, a big glowing heart made of bubbles bursting beside her, stars, sparkles | cast: C1 | texts: [narration|-|left|horizontal] 心里有什么东西一下子冒泡了。; [sfx|-|center|horizontal] 咕嘟`;

export const COMIC_BOARD_BREAKOUT = `【版式示范：出格｜适合对峙、擦肩、告白前一刻、关系转折、动作戏】
page.base: comic, manga, monochrome, 3 panels, vertical split, character breaking out of the panel border, standing on white margin, overlapping panels, hands almost touching across the panel border, vertical speech bubble in the white space, dramatic
characters:
- C1 | ref: the white-haired one | boy, short messy white hair, tank top
- C2 | ref: the dark-haired one | boy, black spiky hair, sleeveless shirt, shorts, boots
panels:
- P1 | box: left half | description: left tall panel, close-up, side profile looking down, half the face in shadow, screentone background | cast: C1 | texts: []
- P2 | box: right half | description: right side, full body, the dark-haired one walking out of the panel onto the white page margin, reaching a hand toward the left panel | cast: C2 | texts: [speech|C2|left|vertical] 「……别走。」
- P3 | box: inset top right | description: small panel, close-up, looking back over the shoulder, surprised | cast: C1 | texts: []`;
