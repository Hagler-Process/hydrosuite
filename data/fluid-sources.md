# Fluids with a second temperature (quick-fix branch)

Rule used: a fluid gets a temperature table only where a published table exists and was read from the source itself. Nothing is estimated, fitted or extended past the printed range. The tables are in `fluid-curves.js`. The page refuses a temperature outside each table.

Starting point: 17 fluids in `dean-ra-select.js` (`FLUIDS`) had properties at one temperature only.

## Filled (4)

| Fluid | Range | Source |
|---|---|---|
| Steam Condensate | 50 to 194 F (10 to 90 C) | IAPWS R7-97(2012) density and IAPWS R12-08 viscosity. Same water tables this tool already uses for Water. Condensate is pure water. Stops below the atmospheric boiling point. |
| Seawater (35 g/kg) | 32 to 176 F (0 to 80 C) | MIT Seawater Property Tables v3.1.3, Nayar, Sharqawy, Banchik, Lienhard (2016), density and dynamic viscosity at P0, S = 35 g/kg. https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf |
| Methanol | 32 to 140 F (0 to 60 C) | NIST Chemistry WebBook fluid properties, methanol (C67561), saturated liquid. https://webbook.nist.gov/cgi/fluid.cgi?ID=C67561 (Type=SatP, 273.15 to 333.15 K) |
| NaOH 10% | 68 to 212 F (20 to 100 C) | Westlake Vinnolit caustic soda data sheet: viscosity table and density table (density from International Critical Tables vol. III p. 79). https://www.westlakevinnolit.com/wp-content/uploads/2022/05/New_Product-data-sheet-NaOH50-en_05.05.2022.pdf. Density agrees with the Dow Caustic Soda Solution Handbook table 4 (https://hvhindustrial.com/storage/pdfs/Dow-caustic-soda-solution.pdf). |

Check against the value that was already stored at the listed temperature:

| Fluid | Stored | Source at that temperature |
|---|---|---|
| Steam Condensate, 90 C | SG 0.965, 0.314 cP | SG 0.9652, 0.315 cP |
| Seawater, 20 C | SG 1.025, 1.072 cP | SG 1.0249, 1.077 cP |
| Methanol, 20 C | SG 0.791, 0.59 cP | SG 0.7909, 0.585 cP |
| NaOH 10%, 20 C | SG 1.11, 1.5 cP | SG 1.109, 1.70 cP (13% higher) |

At the listed temperature the page now uses the table value, so results shift slightly (largest: NaOH viscosity). The dropdown labels for Steam Condensate, Seawater and Methanol still print the old stored numbers (they differ from the table by under 1%). NaOH was synced, see below.

## Liquid Ammonia (corrected Dec 6, approved by Blake)

The stored point was SG 0.610 and 0.16 cP at -33 C. NIST gives SG 0.681 and 0.251 cP at -33 C. The old SG matches NIST's 20 C value (0.610), so the old point looks like room-temperature data with the wrong temperature on it.

Now: a table from -33 to 50 C (-27.4 to 122 F), from the NIST Chemistry WebBook, ammonia (C7664417), saturated liquid. https://webbook.nist.gov/cgi/fluid.cgi?ID=C7664417 (Type=SatP, 240.15 K, then 243.15 to 323.15 K in 10 K steps).

| T (K) | T (F) | Density (kg/m3) | Viscosity (uPa s) | Sat. pressure (MPa) |
|---|---|---|---|---|
| 240.15 | -27.4 | 681.246 | 250.487 | 0.102942 |
| 243.15 | -22 | 677.541 | 239.865 | 0.119376 |
| 253.15 | -4 | 664.966 | 209.381 | 0.190026 |
| 263.15 | 14 | 652.014 | 184.892 | 0.290640 |
| 273.15 | 32 | 638.638 | 164.827 | 0.429248 |
| 283.15 | 50 | 624.784 | 148.046 | 0.614790 |
| 293.15 | 68 | 610.387 | 133.721 | 0.857040 |
| 303.15 | 86 | 595.364 | 121.241 | 1.16654 |
| 313.15 | 104 | 579.610 | 110.161 | 1.55453 |
| 323.15 | 122 | 562.988 | 100.147 | 2.03297 |

The NIST saturation pressures, plus 238.15 K (0.0930420 MPa), are also in `fluid-vapor.js`. Ammonia boils at about -28 F at atmospheric pressure, so the page now asks for a suction pressure or NPSHa before it will select a pump, the same as other boiling fluids. The dropdown label and `FLUIDS` now read SG 0.681, 0.251 cP at -33 C.

NaOH 10%: the dropdown label and `FLUIDS` were synced to the table value at 68 F (SG 1.109, 1.70 cP).

## Not sourced (12): left at one temperature

| Fluid | Why |
|---|---|
| Ethanol | Not in the NIST WebBook fluid list. Only aggregator sites found. |
| HCl 20% | Density table is published (Perry's 6th ed., Solvay PCH-1300-0001). The temperature dependence of viscosity was only found on calculator sites (Laliberte 2009 model). No primary table read. |
| H2SO4 98%, H2SO4 10% | Hays Chemicals booklet B907/98 has a density table and a viscosity graph, but I only reached the graph through a third-party read-off. Veolia and GESTIS give 20 C only. |
| Jet Fuel A | CRC Report 530 (1983) has the viscosity chart and nominal density, but I only found it transcribed on a calculator site. The NTSB docket copy of CRC 530 has not been read. |
| Gasoline, Diesel / No.2, Light Crude, Medium Crude, Fuel Oil No.6 | Commodity ranges. No single published table for these grades. |
| Lube Oil ISO VG 32, ISO VG 68 | ISO 3448 fixes viscosity at 40 C only. The 100 C value depends on the oil's viscosity index. A product data sheet would need to be chosen. |
