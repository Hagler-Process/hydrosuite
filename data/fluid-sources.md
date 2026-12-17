# Fluid property sources

The Dean selector offers thermal fluids, water, and glycol. Each oil and glycol entry in `fluid-curves.js` is `[°F, specific gravity g/cm³, kinematic viscosity cSt]`. Water in `dean-ra-select.js` is `[°F, specific gravity g/cm³, dynamic viscosity cP]`. Viscosity is interpolated on a log scale. Nothing is extended past the published end of its source table. A temperature above the fluid's maximum use, or outside the table, is refused.

## Thermal / heat transfer fluids

| Fluid | Use limit | Source |
|---|---|---|
| Therminol 55 | 600 °F (recommended bulk 570 °F) | Eastman bulletin TF-8994 |
| Therminol 66 | 650 °F | Eastman bulletin TF-8695 |
| Therminol VP-1 | 750 °F | Eastman bulletin TF-9141 |
| Dowtherm A | 53.6 to 750 °F | Dow DOWTHERM A technical manual, Form No. 176-1337-397, Table 2. Cross-checked with TDS 176-01463-01. |
| Dowtherm Q | −30 to 625 °F | Dow DOWTHERM Q technical manual, Form No. 176-01407-697, Table 4 |
| Syltherm 800 | −40 to 750 °F | Dow SYLTHERM 800 manual, Form No. 176-01435-1097, Table 4 |
| Syltherm XLT | −150 to 500 °F | Dow SYLTHERM XLT manual, Form No. 176-01434-298, Table 4 |
| Marlotherm SH | 620 °F bulk | Eastman product guide MT-10741 |

Tables for Dowtherm A, Dowtherm Q, Syltherm 800, and Syltherm XLT include the published rows past the recommended maximum so a temperature at the use limit can be interpolated. Those extra rows are not used above the limit.

## Water

Saturated liquid water from 32 to 400 °F in 10 °F steps, plus 400 °F. Density is IAPWS-95 and viscosity is IAPWS 2008, evaluated with CoolProp 8.0.0 (the formulations NIST WebBook / REFPROP use). Specific gravity is linear between points. Dynamic viscosity is log-linear.

## Glycol

| Fluid | Use limit | Source |
|---|---|---|
| Ethylene glycol 30% and 50% by volume | 250 °F | Dow DOWTHERM SR-1 engineering guide |
| Propylene glycol 30% and 50% by volume | 250 °F | Dow DOWFROST engineering guide |

## Not on the menu

Fixed-temperature water clones, steam condensate, seawater, mineral oil, hydrocarbons, and chemicals were removed. A saved duty or URL that still names one of those ids uses water. Paratherm fluids are not listed; current manufacturer tables were not available to verify.
