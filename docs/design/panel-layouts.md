# Panel layouts

Merged into the [design guide](guide.md) on 24 November 2026, which is now the one source for how Mobius looks
and behaves. The old text is in [the archive](../archive/design-panel-layouts.md).

## A second layout for an app

`PanelLayout` takes a `mode` ("edit" in Photo). What is shown and each dock's size are then kept for that mode on
their own, so an app can have one arrangement for choosing a document and another for working in it
(`docs/design/layout-families.md`). The app's name for styles and the Panels menu does not change.
