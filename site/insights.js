/* Before Vercel Web Analytics counts a visit (demo-app/src/launch.mjs): the address of the page goes without its fragment and
   without anything after "?", except the usual labels of a campaign link (utm_..., ref). */
(function () {
  "use strict";
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  window.va("beforeSend", function (event) {
    var url = new URL(event.url, location.origin), kept = new URLSearchParams();
    url.searchParams.forEach(function (value, key) { if (/^(utm_[a-z]+|ref)$/.test(key)) kept.append(key, value); });
    url.search = kept.toString();
    url.hash = "";
    return Object.assign({}, event, { url: url.toString() });
  });
})();
