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

At the listed temperature the page now uses the table value, so results shift slightly (largest: NaOH viscosity). The dropdown label for each fluid in `index.html` still prints the old stored number. Say the word and I will sync the labels and `FLUIDS` to the table.

## Source found, but it disagrees with the stored value (1), not applied

| Fluid | Stored (-33 C) | NIST WebBook ammonia (C7664417), saturated liquid, 240 K (-33.15 C) |
|---|---|---|
| Liquid Ammonia | SG 0.610, 0.16 cP | SG 0.6814, 0.251 cP |

NIST saturated liquid: 240 K 681.43 kg/m3, 251.04 uPa s; 250 K 668.97, 218.25; 260 K 656.14, 192.06; 270 K 642.90, 170.75; 280 K 629.20, 153.03; 290 K 614.99, 138.01; 300 K 600.17, 125.00; 310 K 584.66, 113.52; 320 K 568.33, 103.20; 330 K 551.01, 93.773.
The stored number looks wrong (11% on density, 36% on viscosity). Adding the table would change the existing result, so this needs a decision first.

## Not sourced (12): left at one temperature

| Fluid | Why |
|---|---|
| Ethanol | Not in the NIST WebBook fluid list. Only aggregator sites found. |
| HCl 20% | Density table is published (Perry's 6th ed., Solvay PCH-1300-0001). The temperature dependence of viscosity was only found on calculator sites (Laliberte 2009 model). No primary table read. |
| H2SO4 98%, H2SO4 10% | Hays Chemicals booklet B907/98 has a density table and a viscosity graph, but I only reached the graph through a third-party read-off. Veolia and GESTIS give 20 C only. |
| Jet Fuel A | CRC Report 530 (1983) has the viscosity chart and nominal density, but I only found it transcribed on a calculator site. The NTSB docket copy of CRC 530 has not been read. |
| Gasoline, Diesel / No.2, Light Crude, Medium Crude, Fuel Oil No.6 | Commodity ranges. No single published table for these grades. |
| Lube Oil ISO VG 32, ISO VG 68 | ISO 3448 fixes viscosity at 40 C only. The 100 C value depends on the oil's viscosity index. A product data sheet would need to be chosen. |
