# Name: availability and trademark risk

**Status: not cleared for public use.** Zynk is the working name. Nothing may be published under it (npm package, GitHub organization, Homebrew formula, domain, website, announcement) until the trademark check below is done and the open items are decided.

## Origin

Burzynski → "zyn" + _sync_: agents working in sync. Zynk is meant as an umbrella brand. This terminal is the first product; others such as "Zynk Orbit" are planned under the same name.

## Availability check (2026-11-29)

Checked with `npm view`, the GitHub API, `brew info`/`brew search`, `whois` and RDAP. These results are a snapshot and can change at any time; check again right before claiming anything.

| Channel  | Name                | Result                                                                                                                                             |
| -------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm      | `zynk`              | Free (404)                                                                                                                                         |
| npm      | `zynk-cli`          | Free (404)                                                                                                                                         |
| npm      | `@zynk/cli`         | No package (404). Whether the `@zynk` scope (npm user/org) can be claimed was not checked.                                                         |
| GitHub   | user `zynk`         | **Taken.** Personal account created 2014, 57 public repositories                                                                                   |
| GitHub   | org `zynklabs`      | **Taken.** Unrelated organization (Solana protocol code)                                                                                           |
| GitHub   | user `zynk-dev`     | **Taken**                                                                                                                                          |
| GitHub   | `zynkhq`            | Free                                                                                                                                               |
| GitHub   | repo `corasan/zynk` | **Existing developer CLI named zynk** (manages Expo environment variables and triggers builds), 13 stars. Same name, same category (developer CLI) |
| Homebrew | `zynk`              | Free: no formula or cask in the default taps                                                                                                       |
| Domain   | `zynk.com`          | **Registered** 2006 (Cloudflare)                                                                                                                   |
| Domain   | `zynk.io`           | **Registered** 2021 (Namecheap)                                                                                                                    |
| Domain   | `zynk.ai`           | **Registered** 2023 (Namecheap)                                                                                                                    |
| Domain   | `zynk.dev`          | **Registered** 2022                                                                                                                                |
| Domain   | `zynk.app`          | **Registered** 2024                                                                                                                                |
| Domain   | `zynk.sh`           | Free (whois: "Domain not found")                                                                                                                   |

Takeaways:

- The bare name is taken on GitHub and on every major domain TLD. Realistic options: a `zynkhq` org, a composed domain (for example `getzynk.*` or `zynk.sh`), or a different name.
- On npm and Homebrew `zynk` is free today. Before claiming it, keep in mind that another developer CLI already uses the name on GitHub.

## Trademark risk: Zynq (AMD)

"Zynq" is AMD's trademark (from the Xilinx acquisition) for its SoC and FPGA families (Zynq-7000, Zynq UltraScale+ MPSoC/RFSoC). "Zynk" differs by a single letter and sounds the same in English. Both names are in computing, and AMD owns well-established developer tooling and documentation around Zynq. The risk is a likelihood-of-confusion objection or an opposition against a "Zynk" registration in software classes (Nice class 9 and class 42), and possible confusion in search results and among developers.

Other unrelated "Zynk" businesses exist (the `zynklabs` organization, the domain holders above). Their trademark filings were not checked.

## Required before public use

1. Search the USPTO, EUIPO and INPI (Brazil) databases for "ZYNK" and phonetic equivalents ("ZYNQ", "ZINK", "SYNC" marks in classes 9 and 42). Get professional advice if anything is close.
2. Decide on the GitHub organization and domain given the table above.
3. Claim the npm name and `@zynk` scope (if available) only after steps 1 and 2.
4. Repeat the availability check and update this file.

This document is an engineering risk note, not legal advice.
