# NOTICE

## BoltStation
Copyright (C) 2026 Joeri, PE5JW. Frontend en scripts: MIT-licentie (zie `LICENSE`).

## station-engine
BoltStation bevat **geen** engine-broncode of -binaries. Het install-script haalt de
broncode op van https://github.com/pe5jw/station-engine (een ongewijzigde fork van
https://github.com/Zeus-SDR/station-engine) en bouwt die lokaal.

station-engine valt grotendeels onder **GPL-2.0-or-later**, met delen onder
GPL-3.0-or-later en LGPL; zie de `LICENSE`- en `THIRD-PARTY-NOTICES`-bestanden in die
repository. De licentie geeft geen rechten op de namen en logo's van dat project;
BoltStation gebruikt die daarom niet.

## engine-patches/
De bestanden in `engine-patches/` zijn wijzigingen op station-engine en vallen onder
**GPL-2.0-or-later**.

## Binaries verspreiden
Wie een gebouwde engine doorgeeft (bijv. in een release-zip) moet de GPL-voorwaarden
volgen: licentieteksten meeleveren en de bijbehorende broncode beschikbaar maken
(de vastgepinde commit uit `engine.lock` plus `engine-patches/`).
