# Connect Agent button.

Two words, the same on every site and for every provider. Make it fit your page, then copy the code.

**HTML**

``` html
<script src="/connect-agent.js" defer></script>

<connect-agent action="/agent/connect">
  <input type="hidden" name="csrf" value="{your token}">
</connect-agent>
```

## Colours

| Colour  | Background | Text      | Contrast    | Use it                   |
|---------|------------|-----------|-------------|--------------------------|
| Black   | `#111111`  | `#ffffff` | 18.9:1      | Default on light pages   |
| White   | `#ffffff`  | `#111111` | 18.9:1      | Default on dark pages    |
| Outline | None       | `#111111` | Your page’s | Takes the page behind it |
| Amber   | `#ffb000`  | `#171d1a` | 9.3:1       | Warm accent              |
| Green   | `#17593f`  | `#ffffff` | 8.3:1       | Quiet accent             |

On dark pages, set `theme="dark"`: black gets a light border, outline turns white and the focus ring adapts. White stands out most there. With `theme="auto"` the button follows the visitor’s light or dark setting; use it only if your page does too.

## Size and space

**Diagram: Measures of the medium button.** 44 pixels high, text of 16 pixels in semibold, 20 pixels of padding at each side, corners of 10 pixels, and free space of half the height, 22 pixels, on every side.

| Size   | Height | Text  | Where                               |
|--------|--------|-------|-------------------------------------|
| Small  | 40 px  | 14 px | Headers and tight rows              |
| Medium | 44 px  | 16 px | Everywhere else. The default        |
| Large  | 52 px  | 18 px | Where connecting is the main action |

Three shapes: rounded, pill (fully round ends) and square (straight corners). Match the other buttons on your page.

## States

- **Ready.** Waiting for a press.

- **Connecting.** The words stay and the button fades. A second press does nothing.

- **Connected.** The address that is connected, as plain text. A press leads to your settings.

- **Off.** Faded, and it cannot be pressed.

## Do and don’t

- **Do.** Keep the two words, alone.

- **Don’t.** Add a logo, an icon or a provider’s name.

- **Do.** Pick the colour that stands out on your page.

- **Don’t.** Recolour it, or let it fade into the page.

- **Do.** Leave half its height free around it.

- **Don’t.** Crowd, stretch or shrink it.

- **Do.** Name the provider in the step that follows.

- **Don’t.** Ask for the passkey, or draw a sign-in code, yourself.

The button is reserved for sites that accept a handle at any conforming provider. An integration with a single provider uses that provider’s own name instead, such as “Link twoyoo”. A demo says that it is one. Showing the button does not mean that a site or a provider was checked or approved by anyone.

## Add it to your site

1.  ### Serve the script yourself

    Download [connect-agent.js](https://xagentconnect.com/button/connect-agent.js) and paste the code above into your page. The script contacts nobody, stores nothing and works under a strict content security policy.

2.  ### Receive the choice

    The button opens a panel, asks for the person’s agent address and posts it to your `action`, with your own hidden fields.

    **What your server receives**

    ``` http
    POST /agent/connect
    Content-Type: application/x-www-form-urlencoded

    # the person typed an address
    csrf=...&handle=alan.provider.example

    # or wants to get an agent at a provider you list
    csrf=...&provider=https://agents.example
    ```

3.  ### Send the person to their provider

    Check your token, find the provider from the address and send the person to its own page, where they approve with a passkey. The [website guide](https://xagentconnect.com/developers/website.md) has each step.

4.  ### Show that it worked

    **Connected**

    ``` html
    <connect-agent state="connected" handle="alan.provider.example"></connect-agent>
    ```

## People who have no agent yet

List providers that let people sign up in the same visit. They appear below the address field, in your order and with equal weight.

**Offer providers**

``` html
<connect-agent action="/agent/connect">
  <input type="hidden" name="csrf" value="{your token}">
  <data value="https://agents.example">Agents Example</data>
  <data value="https://provider.example">Provider Example</data>
</connect-agent>
```

The address field comes first and accepts any provider, listed or not. List more than one when you can, preselect none, and say so if someone pays to be there. twoyoo is one option among others. How the visit works: [section 6.6](https://xagentconnect.com/developers/specification.md).

## Reference

| Attribute  | Values                                          | Default                        |
|------------|-------------------------------------------------|--------------------------------|
| `action`   | An address on your own site                     | None                           |
| `color`    | `black`, `white`, `outline`, `amber`, `green`   | Black, or white on a dark page |
| `shape`    | `rounded`, `pill`, `square`                     | `rounded`                      |
| `size`     | `small`, `medium`, `large`                      | `medium`                       |
| `theme`    | `light`, `dark`, `auto`. It describes your page | `light`                        |
| `state`    | `connecting`, `connected`                       | None                           |
| `handle`   | The connected address                           | None                           |
| `disabled` | Present or not                                  | Not present                    |

| Event                  | When                                                       | Use it to                                     |
|------------------------|------------------------------------------------------------|-----------------------------------------------|
| `connect-agent:press`  | Pressed, before the panel opens                            | Show your own panel, after `preventDefault()` |
| `connect-agent:submit` | An address or provider was chosen; it is in `event.detail` | Send it yourself, after `preventDefault()`    |
| `connect-agent:manage` | Pressed while connected                                    | Open your settings                            |

If your content security policy has `form-action`, some browsers also apply it to the redirect that follows the form. Then handle `connect-agent:submit`, post with `fetch` and go to the address your server answers.

## Accessibility

**Keyboard.** A real button: Tab reaches it, Enter and Space press it. The panel keeps the focus, and Escape closes it.

**Focus.** A 3 px ring in two tones, visible on light and dark pages.

**Contrast.** At least 8:1 between text and background. With the outline, check it against your page.

**Screen readers.** The name is the text you see. “Connecting” and “Agent connected” are announced.

**Touch.** At least 40 px high. Use medium or large where fingers are likely.

**Preferences.** Reduced motion and high contrast modes are respected.

## The button, by version

Each version of `connect-agent.js` has its own address, and its number in the first line of the file. Once released, that file never changes. The current one is [v0.2.0](https://xagentconnect.com/button/v0.2.0/connect-agent.js). Serve it from your own site, and let the browser check it: with `integrity`, a file that differs in one byte does not run.

**Your page, v0.2.0**

``` html
<script src="/connect-agent.js" integrity="sha384-QKrAQVTuXn6iBLBfOIWok+ZqjBB5R0PXU+UERQsaG2RWVBavIOvGbBiWabrLArgD" crossorigin="anonymous" defer></script>
```

| Version                                                            | Date            | What changed                                                                                                     |
|--------------------------------------------------------------------|-----------------|------------------------------------------------------------------------------------------------------------------|
| [v0.2.0](https://xagentconnect.com/button/v0.2.0/connect-agent.js) | Open for review | “No agent yet?” is now an invitation: a tinted box with one filled button for each provider.                     |
| [v0.1.0](https://xagentconnect.com/button/v0.1.0/connect-agent.js) | 2026-12-24      | First version: the button, its panel for an agent’s address or a provider, and the form post to your own server. |

When you update the file, update its hash too. It is the same file as in the downloads.

## Downloads

| File                                                                                  | What it is                                                                                                                            |
|---------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------|
| [connect-agent-button.zip](https://xagentconnect.com/button/connect-agent-button.zip) | Everything below, with every image                                                                                                    |
| [connect-agent.js](https://xagentconnect.com/button/connect-agent.js)                 | The button and its panel, in one file                                                                                                 |
| [connect-agent.css](https://xagentconnect.com/button/connect-agent.css)               | The button as a plain link, for pages without scripts                                                                                 |
| Images, SVG and PNG                                                                   | Every colour, shape and size. Build one above and take its files, or find it in the zip by name: `connect-agent-green-pill-large.svg` |

An image is only a picture: put it inside a real link or button named “Connect Agent”. Code and images are Apache-2.0. The exact rules are in [Appendix A](https://xagentconnect.com/developers/specification.md) of the specification.
