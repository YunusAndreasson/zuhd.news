---
title: "Linux Flaw Grants Full Control"
date: "2026-12-22T20:30:45Z"
category: "tech"
location: "United States"
lat: 28.06
lng: -82.41
sources:
  - name: "Ars Technica"
    url: "https://arstechnica.com/gadgets/2026/12/dirty-wrap-is-the-latest-in-a-string-of-linux-kernel-vulnerabilities/"
    country: "US"
    sentiment: -0.2
    image: "https://cdn.arstechnica.net/wp-content/uploads/2026/12/Dirty_Wrap_Fedora_Sudo_User-e1797964681736-1152x648.jpg"
    angle: "stresses that earlier Copy Fail and Dirty Frag mitigations do not cover Dirty Wrap, and that it is not a standalone remote exploit"
concepts:
  - "Linux kernel"
  - "Kernel (operating system)"
  - "Cache (computing)"
  - "Software bug"
  - "Vulnerability (computing)"
entities: []
subjects: []
venues: []
thermal: false
starterReview: {"revision":"f426ae4bbdadfdabd5d9c6274ab707b552a20ec9c0c51eb2a4cba877ca95666a","domain":"technology","exclusions":[],"actors":"nonpartisan","measurement":"8 years","sourceIndex":0,"subjectChart":null}
starterEligible: true
---

United States — An AI audit exposed a bug hidden for 8 years.

Any local Linux user can take full control in seconds, with many Ubuntu systems unpatched.

The Dirty Wrap flaw alters a file's cached copy in memory, so checks of the disk can miss tampering.

It needs an existing foothold, though researcher Juan Agustin Niccolini showed a default Docker container suffices on Ubuntu.

The exploit is public, and unpatched users can disable kernel-level encryption, at some cost to networking.
