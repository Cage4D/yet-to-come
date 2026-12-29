# Projects broken by a date

Public reports, each opened and checked on 29 December 2026. None of these projects is a partner or user of Yet to Come.

## 1. OpenSSL: warned a year ahead, broke on the day

- 6 May 2021: an openSUSE developer moved the build date past 1 June 2022 and saw OpenSSL's tests fail on expired certificates. [Report 15179](https://github.com/openssl/openssl/issues/15179)
- 1 June 2022: the certificates expired. The same day, someone wrote in the report that they had lost a whole day to it and got through by setting their clock back.
- 1 June 2022: maintainers opened the first fixes that day, [18444](https://github.com/openssl/openssl/pull/18444) and [18446](https://github.com/openssl/openssl/pull/18446). More certificates followed in [18467](https://github.com/openssl/openssl/pull/18467).
- We checked the file ourselves. In version 1.1.1n, `test/certs/embeddedSCTs1.pem` expires on 1 June 2022, but the text "2022" appears nowhere in it, because the date is encoded. Searching for dates would miss it.

## 2. Go: found by building in 2028, broke five days later

- 27 December 2024: a Debian developer rebuilt every package with the year set to 2028, and Go 1.23 failed. [Debian bug 1091497](https://bugs.debian.org/cgi-bin/bugreport.cgi?bug=1091497)
- 1 January 2025: Go's own test machines started failing, because test certificates had expired at midnight. [Report 71077](https://github.com/golang/go/issues/71077)
- 2 January 2025: fixed by giving those tests a fixed clock. [The change](https://github.com/golang/go/commit/d1d93129506c78cc8ee25644384286822d93c81a). Fixes for Go 1.22 and 1.23 were requested too.
- The Debian developer linked the two in [report 71089](https://github.com/golang/go/issues/71089), which was closed as a duplicate of 71077.

## 3. Cardano Wallet: the same failure two Aprils running, with a third due

- April 2025: the secure connection tests failed. [Report 5070](https://github.com/cardano-foundation/cardano-wallet/issues/5070), fixed by [renewing the certificates](https://github.com/cardano-foundation/cardano-wallet/pull/5071)
- April 2026: they failed again. The first guess was a flaky test; the cause was certificates that expired on 7 April. [Report 5240](https://github.com/cardano-foundation/cardano-wallet/issues/5240)
- 10 April 2027: due to fail again. Someone moved the clock and showed the tests pass on 9 April and one fails on 11 April. [Report 5495](https://github.com/cardano-foundation/cardano-wallet/issues/5495), still open when checked

## Also useful

- **Scale:** in May 2024 the same Debian developer built the next Debian release with the clock set to 10 June 2028 and found around 50 packages with this kind of problem. [Their message](https://lists.debian.org/debian-devel/2024/05/msg00414.html)
- **Spare:** Apicurio Registry's test certificate expired on 11 November 2026, and the report says every pull request then failed its checks. [Report 11069](https://github.com/Apicurio/apicurio-registry/issues/11069), [fixed the next day](https://github.com/Apicurio/apicurio-registry/pull/11085)

## What these do and don't show

- They broke tests and builds. None of these reports says the product failed for its users.
- All three main examples are expired test certificates. Other causes exist, such as the cookie dates in [tough-cookie](https://github.com/salesforce/tough-cookie/issues/699).
- Others moved the clock before us. We didn't invent the method.
