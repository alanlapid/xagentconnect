"""What the site says about who implements the specification: one switch and both wordings, so that every page changes
together. True only once the checker ends in `pass`, with a real connection, against the public service:
node conformance/xac-check.mjs --provider twoyoo.com --handle <handle> --connect --public <address> --report report.json
Keep the report. Section 15 of the specification says the same in its own words: launch.mjs compares them."""
TWOYOO_PASSED = True

_SAY = {
    # key: (before, after)
    "status": ("No conforming implementation is known yet;",
               "First implementation: twoyoo, in beta, whose provider side passed the partial conformance checker with a real connection, most recently on 28 December 2026. Independent implementations are still to come;"),
    "first_site": ("it is new, so I would be among the first, building and testing against a local demo until conforming providers appear.",
                   "it is new, so I would be among the first. I can build and test against a local demo, and twoyoo, in beta, is the first provider to connect to."),
    "first_agent": ("No conforming provider is known yet, so mine could be the first.",
                    "The first implementation is twoyoo, a service by the initiator, in beta. Mine could be the first independent one."),
    "link": ("built separately from the specification.",
             "built separately from the specification. A site that uses the standard button reaches twoyoo agents too, through the specification."),
    "curious": ("the first websites and providers are still to come. twoyoo, one agent provider, has its own integration in beta, built separately.",
                "the first provider, twoyoo, is in beta. The first independent websites and providers are still to come."),
    "exists": ("It is built separately from the specification. As a provider, twoyoo also declares version 0.1 of the specification; the check with a real connection is still ahead:",
               "It is built separately from the specification. twoyoo is also the first implementation of the specification itself, as a provider: it passed the partial checker with a real connection, most recently on 28 December 2026, and announces versions 0.1 and 0.2 (a draft). Its own integration:"),
    "missing": ("No conforming implementation is known, and interoperability has not been tested between independent implementations.",
                "An independent implementation: the first one, twoyoo, is by the initiator of the specification. Interoperability has not been tested between independent implementations."),
    "any_provider": ("Open to its first providers. A local one is in the ", "First implementation: twoyoo, in beta. A local one is in the "),
    "stands": ("Closed beta; testers are admitted one by one. Link twoyoo is built separately from the specification. As a provider, twoyoo also declares version 0.1 of the specification; the check with a real connection is still ahead.",
               "Closed beta; testers are admitted one by one. First implementation of the specification: its provider side passed the partial checker with a real connection, most recently on 28 December 2026. It announces versions 0.1 and 0.2, which is a draft. Link twoyoo is a separate integration."),
}
def say(key):
    return _SAY[key][TWOYOO_PASSED]

# For the home page. The result and its scope are in conformance/README.md.
HOME_ROW = [("First implementation", 'twoyoo, the first provider to pass the <a href="/developers/conformance#first-result">conformance check</a> on its live service.')] if TWOYOO_PASSED else []
