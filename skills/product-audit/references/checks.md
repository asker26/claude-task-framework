# What to look for

Not a form to fill in. Each line has caught a real problem; report only what you find.

## Phone
- Is the thing the screen is for visible without scrolling? (A five-week calendar pushed every time slot below the fold, so tapping a day seemed to do nothing.)
- Horizontal scroll, cut-off buttons, tables that don't become cards.
- Targets under 44px that get tapped often; under 24px anywhere.
- Inputs under 16px zoom the page on iOS. Sticky bars need a solid background and safe-area padding.

## Layout and hierarchy
- One obvious primary action per screen. A second copy of the same information is noise.
- Steps that only confirm what was just chosen can usually go.
- Long undifferentiated lists need grouping or columns.
- A narrow container on a wide screen may never show the desktop layout at all (check embeds and demo widgets).

## States
- Loading: does the page flash skeleton, then spinner, then content? Does going back spin again?
- Empty, error, one item, hundreds, very long names, the longest language.
- Does anything keep showing stale content while loading with no sign of it?
- Is something offered that can't be chosen (closed days, full slots) without saying why?

## Motion
- Where does a dialog or menu come from, and does it leave the same way? Stacked transforms from two libraries make things fly in diagonally.
- `transition-all`, lifts on things that aren't clickable, press feedback on some buttons only, slow ease-in openings, no reduced-motion handling.

## Looks
- Is the intended font actually loading? Check the computed font, not the CSS.
- Are colors from tokens? Pure black, saturated defaults and many greys read as amateur.
- Spacing and radius from a scale, or each component its own.

## Trust
- Price, duration, time zone and what happens next visible before committing.
- No browser-native `confirm()` in a designed product.
- Console errors and failed requests during the journey.
