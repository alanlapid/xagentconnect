# Results

Code: commit `ea03a22` of this repository, in this folder. Run on 26 December 2026 with Node 22.23.5. Vectors: `vacationrentalprotocol/vrp-spec` at `00768e03c7d3e098a5b2caf9c568305aa8fcfaa9`.

Run it again from the repository root:

```sh
node examples/vrp-demo/vectors.mjs
```

## One live offer

26 December 2026, 10:21 UTC. GET requests only to `villaakerlyckan.se`: discovery document, keys, one offer for 12 to 15 February 2027, 2 guests. Checked with `verify.mjs`.

| Real | Simplified or not done |
|---|---|
| Host, domain, keys (`villaakerlyckan.se-2026-05-18-01`) and signed offer | Only the Public Suffix List and top-level domain entries that come with the vectors |
| Signature, freshness, domain binding, availability, price (SEK 6965), booking URL, quoting permission: all affirmed | The booking URL was not opened; nothing was booked or paid |

The demo flow itself (`flow.mjs`) uses an invented host and runs on this machine. It does not call the live node.

## Vectors

```
PASS  offer  "valid_fresh_offer"
PASS  offer  "valid_signature_expired_offer"
PASS  offer  "tampered_signature"
PASS  offer  "kid_not_in_jwks"
PASS  offer  "wrong_key_for_kid"
PASS  signed-offer  "verified-stay-offer.signed.v0.1"
PASS  host-domain/host_owned  "example.com"
PASS  host-domain/host_owned  "example.co.uk"
PASS  host-domain/host_owned  "example-host.invalid"
PASS  host-domain/host_owned  "xn--exmple-cua.com"
PASS  host-domain/host_owned  "example.xn--55qx5d.cn"
PASS  host-domain/host_owned  "host.example.ck"
PASS  host-domain/host_owned  "www.ck"
PASS  host-domain/host_owned  "www.example.com"
PASS  host-domain/host_owned  "villa.platform.example"
PASS  host-domain/host_owned  "com"
PASS  host-domain/host_owned  "co.uk"
PASS  host-domain/host_owned  "xn--55qx5d.cn"
PASS  host-domain/host_owned  "example.ck"
PASS  host-domain/host_owned  "Example.com"
PASS  host-domain/host_owned  "example.com."
PASS  host-domain/host_owned  "exämple.com"
PASS  host-domain/real_world  "example.se"
PASS  host-domain/real_world  "villa.myshopify.com"
PASS  host-domain/real_world  "villa.wixsite.com"
PASS  host-domain/real_world  "villa.airbnb.com"
PASS  host-domain/real_world  "villa.hemmabo.com"
PASS  host-domain/real_world  "annanvilla.exempelplattform.com"
PASS  host-domain/real_world  "villa.booking"
PASS  host-domain/real_world  "villa.hotels"
PASS  host-domain/real_world  "villa.amazon"
PASS  host-domain/real_world  "villa.google"
PASS  host-domain/offer_binding  "offer_names_fetched_domain"
PASS  host-domain/offer_binding  "offer_names_another_domain"
PASS  host-domain/offer_binding  "discovery_names_another_domain"
PASS  host-domain/node_url  "direct_booking_url https://example-host.invalid/book"
PASS  host-domain/node_url  "direct_booking_url https://www.example-host.invalid/book"
PASS  host-domain/node_url  "direct_booking_url https://EXAMPLE-HOST.invalid/book"
PASS  host-domain/node_url  "direct_booking_url https://example-host.invalid:443/book"
PASS  host-domain/node_url  "direct_booking_url https://book.example-host.invalid/"
PASS  host-domain/node_url  "direct_booking_url https://www.www.example-host.invalid/"
PASS  host-domain/node_url  "direct_booking_url https://other-host.invalid/book"
PASS  host-domain/node_url  "direct_booking_url https://www.other-host.invalid/book"
PASS  host-domain/node_url  "direct_booking_url https://example-host.invalid.other-host.invalid/"
PASS  host-domain/node_url  "direct_booking_url https://wwwexample-host.invalid/"
PASS  host-domain/node_url  "direct_booking_url https://example-host.invalid@other-host.invalid/"
PASS  host-domain/node_url  "direct_booking_url https://guest@example-host.invalid/book"
PASS  host-domain/node_url  "direct_booking_url https://example-host.invalid:8443/book"
PASS  host-domain/node_url  "direct_booking_url http://example-host.invalid/book"
PASS  host-domain/node_url  "direct_booking_url not a url"
PASS  host-domain/node_url  "jwks_url https://example-host.invalid/.well-known/jwks.json"
PASS  host-domain/node_url  "jwks_url https://keys.other-host.invalid/jwks.json"
PASS  host-domain/node_url  "verified_stay_offer_endpoint https://www.example-host.invalid/api/verified-stay-offer"
PASS  host-domain/node_url  "verified_stay_offer_endpoint https://api.example-host.invalid/offer"
PASS  host-domain/redirects  "no_redirect"
PASS  host-domain/redirects  "to_www"
PASS  host-domain/redirects  "to_another_host"
PASS  host-domain/redirects  "via_www_to_another_host"
PASS  host-domain/redirects  "to_http"
PASS  offer-rules  "meets_the_rules"
PASS  offer-rules  "lifetime_900_seconds"
PASS  offer-rules  "lifetime_901_seconds"
PASS  offer-rules  "lifetime_ten_years"
PASS  offer-rules  "lifetime_zero"
PASS  offer-rules  "valid_until_before_generated_at"
PASS  offer-rules  "generated_at_60_seconds_ahead"
PASS  offer-rules  "generated_at_61_seconds_ahead"
PASS  offer-rules  "start_a_year_ahead"
PASS  offer-rules  "expired"
PASS  offer-rules  "valid_until_is_now"
PASS  offer-rules  "valid_until_offset_not_z"
PASS  offer-rules  "valid_until_not_a_date_time"
PASS  offer-rules  "valid_until_30_february"
PASS  offer-rules  "generated_at_missing"
PASS  offer-rules  "lifetime_900_seconds_and_1_ms"
PASS  offer-rules  "generated_at_hour_24"
PASS  offer-rules  "check_in_month_13"
PASS  offer-rules  "check_in_30_february"
PASS  offer-rules  "check_in_31_april"
PASS  offer-rules  "check_in_year_0001"
PASS  offer-rules  "check_in_29_february_leap_year"
PASS  offer-rules  "check_in_29_february_common_year"
PASS  offer-rules  "check_out_equals_check_in"
PASS  offer-rules  "check_out_before_check_in"
PASS  offer-rules  "check_in_today_utc"
PASS  offer-rules  "check_in_day_before_utc"
PASS  offer-rules  "check_in_two_days_before_utc"
PASS  offer-rules  "check_in_last_year"
PASS  offer-rules  "language_two_letters"
PASS  offer-rules  "language_with_region"
PASS  offer-rules  "language_with_script_and_region"
PASS  offer-rules  "language_with_numeric_region"
PASS  offer-rules  "language_lowercase_region"
PASS  offer-rules  "language_trailing_line_break"
PASS  offer-rules  "language_free_text"
PASS  offer-rules  "language_empty"
PASS  offer-rules  "language_words_as_subtags"
PASS  offer-rules  "asked_other_dates"
PASS  offer-rules  "asked_other_check_in"
PASS  offer-rules  "asked_other_check_out"
PASS  offer-rules  "asked_other_guest_count"
PASS  offer-rules  "asked_stay_unknown"
PASS  offer-rules  "request_missing"
PASS  three-state  "discovery-timeout-is-unknown"
PASS  three-state  "invalid-signature-is-unknown-for-quoteable-facts"
PASS  three-state  "expired-valid-until-is-not-fresh"
PASS  three-state  "fresh-available-offer-is-affirmed"
PASS  three-state  "fresh-explicit-unavailable-is-negated"

108 passed, 0 failed
```
