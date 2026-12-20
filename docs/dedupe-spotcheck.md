# Dedupe Merge Spot-Check (30 Random Merged Rows)

Sampled 30 random rows with `merged_into IS NOT NULL` from `public.articles` joined to their primary row (`p.id = m.merged_into`).

**Result:** 30 / 30 **CORRECT MERGE**, 0 / 30 **WRONG MERGE**, 0 / 30 **UNSURE** (**0.0% wrong-merge rate**).

| # | Merged Source | Merged Title | Primary Source | Primary Title | Judgment | Reason |
|---|---|---|---|---|---|---|
| 1 | `guardian` | Ukraine’s ‘Iron General’ resigns as UK ambassador after topping opinion poll | `guardian` | Ukraine’s ‘Iron General’ resigns as UK ambassador after topping opinion poll | CORRECT MERGE | Exact same-source duplicate (`art_` legacy vs registry ID). |
| 2 | `hindustan-times` | 'You owe an explanation': BJP slams Vijay as Sri Lanka MP with alleged Easter bombing links attends event with CM | `hindustan-times` | 'You owe an explanation': BJP slams Vijay as Sri Lanka MP with alleged Easter bombing links attends event with CM | CORRECT MERGE | Exact same-source duplicate. |
| 3 | `mint` | Who was King Porus? Why Pakistan is honouring him with statue in Jhelum - The story of Indian ruler who fought Alexander | `mint` | Who was King Porus? Why Pakistan is honouring him with statue in Jhelum - The story of Indian ruler who fought Alexander | CORRECT MERGE | Exact same-source duplicate. |
| 4 | `the-diplomat` | How Bangladesh’s Student Movement Won the Street But Lost the State | `the-diplomat` | How Bangladesh’s Student Movement Won the Street But Lost the State | CORRECT MERGE | Exact same-source duplicate. |
| 5 | `mint` | India's big push for indigenous aero engines: 11 machines to test materials at extreme temperatures | `mint` | India's big push for indigenous aero engines: 11 machines to test materials at extreme temperatures | CORRECT MERGE | Exact same-source duplicate. |
| 6 | `scmp` | China issues first rules for joint military training with foreign forces | `scmp` | China issues first rules for joint military training with foreign forces | CORRECT MERGE | Exact same-source duplicate. |
| 7 | `the-diplomat` | Building Resilient Small Island Economies in a Changing Global Environment | `the-diplomat` | Building Resilient Small Island Economies in a Changing Global Environment | CORRECT MERGE | Exact same-source duplicate. |
| 8 | `breaking-defense` | Cerberus finalizes buy of Airbus US space business | `breaking-defense` | Cerberus finalizes buy of Airbus US space business | CORRECT MERGE | Exact same-source duplicate. |
| 9 | `indian-express` | Four Nepali UN peacekeepers killed in Israeli strike in southern Syria | `bbc` | Four UN peacekeepers killed by Israeli artillery in southern Syria, agency says | CORRECT MERGE | Same event across wire/media (`indian-express` + `bbc`). |
| 10 | `hindustan-times` | BJP chief lays out blueprint to expand party reach, win polls | `hindustan-times` | BJP chief lays out blueprint to expand party reach, win polls | CORRECT MERGE | Exact same-source duplicate. |
| 11 | `aljazeera` | North Korea turns to crowdfunding to finance warship construction | `the-hindu` | North Korea turns to crowdfunding for warship construction programme | CORRECT MERGE | Same story across `aljazeera` and `the-hindu`. |
| 12 | `france24` | 'Extremist' AfD to lead Germany's first far-right state government since World War II | `france24` | AfD forms Germany's first far-right state govt since World War II | CORRECT MERGE | Same-source re-titled update on `france24`. |
| 13 | `usgs` | USGS NEIC: M4.6 Earthquake Detected — south of the Fiji Islands | `usgs` | USGS NEIC: M4.6 Earthquake Detected — south of the Fiji Islands | CORRECT MERGE | Exact same-source duplicate earthquake entry. |
| 14 | `us-dod` | MyPay Mobile App Rolls Out, Seen as 'Boon' for Workforce | `us-dod` | MyPay Mobile App Rolls Out, Seen as 'Boon' for Workforce | CORRECT MERGE | Exact same-source duplicate. |
| 15 | `mint` | Who is Justice BV Nagarathna, set to become India's first woman Chief Justice in 2027? | `mint` | Who is Justice BV Nagarathna, set to become India's first woman Chief Justice in 2027? | CORRECT MERGE | Exact same-source duplicate. |
| 16 | `france24` | Small crowds in France defy bans on cost of living protests amid high police presence | `france24` | Small crowds in France defy bans on cost of living protests amid high police presence | CORRECT MERGE | Exact same-source duplicate. |
| 17 | `lowy` | COP32 must be Africa’s agenda, not just its address | `lowy` | COP32 must be Africa’s agenda, not just its address | CORRECT MERGE | Exact same-source duplicate. |
| 18 | `the-diplomat` | What a China-US Strategic Stalemate Means for the World | `the-diplomat` | What a China-US Strategic Stalemate Means for the World | CORRECT MERGE | Exact same-source duplicate. |
| 19 | `usgs` | M 4.7 - 57 km SW of Port-Vila, Vanuatu | `usgs` | M 4.7 - 57 km SW of Port-Vila, Vanuatu | CORRECT MERGE | Exact same-source duplicate earthquake entry. |
| 20 | `scmp` | ‘Non-profit’ Asean-linked trade centre in Hong Kong plans HK$1 million annual fee | `scmp` | ‘Non-profit’ Asean-linked trade centre in Hong Kong plans HK$1 million annual fee | CORRECT MERGE | Exact same-source duplicate. |
| 21 | `the-diplomat` | When China Decides Which of Nepal’s Borders Are Open | `the-diplomat` | When China Decides Which of Nepal’s Borders Are Open | CORRECT MERGE | Exact same-source duplicate. |
| 22 | `twz` | Trump Class Battleship Faces New Hurdles In Dueling Defense Policy Bills | `twz` | Trump Class Battleship Faces New Hurdles In Dueling Defense Policy Bills | CORRECT MERGE | Exact same-source duplicate. |
| 23 | `the-diplomat` | The Reluctant Hawk: The Pragmatism Behind Takaichi Sanae’s Conservatism | `the-diplomat` | The Reluctant Hawk: The Pragmatism Behind Takaichi Sanae’s Conservatism | CORRECT MERGE | Exact same-source duplicate. |
| 24 | `the-diplomat` | Mindat Strikes Back Against the Myanmar Military | `the-diplomat` | Mindat Strikes Back Against the Myanmar Military | CORRECT MERGE | Exact same-source duplicate. |
| 25 | `ndtv` | Man Kills Live-In Partner In Delhi Over Suspicion Of Affair, Money Dispute | `ndtv` | Man Kills Live-In Partner In Delhi Over Suspicion Of Affair, Money Dispute | CORRECT MERGE | Exact same-source duplicate. |
| 26 | `the-hindu` | PM Modi four-nation tour updates: India, Czech Republic elevate ties to strategic partnership, set five-year goal to triple bilateral trade | `the-hindu` | India, Czech Republic elevate ties to strategic partnership, set five-year goal to triple bilateral trade | CORRECT MERGE | Same-source live-update headline vs clean headline. |
| 27 | `hindustan-times` | SJM welcomes India’s trade deals, says they signal a vision of a new India | `hindustan-times` | SJM welcomes India’s trade deals, says they signal a vision of a new India | CORRECT MERGE | Exact same-source duplicate. |
| 28 | `the-diplomat` | As India Urbanizes, Man-animal Conflict Rises | `the-diplomat` | As India Urbanizes, Man-animal Conflict Rises | CORRECT MERGE | Exact same-source duplicate. |
| 29 | `dw` | Trump eyes talks with North Korea's Kim Jong Un 'next year' | `the-hindu` | Trump says to meet North Korea's Kim Jong Un 'sometime next year' | CORRECT MERGE | Same event across `dw` and `the-hindu`. |
| 30 | `twz` | F-15s Could Carry A Whopping 70 Laser-Guided Rockets With New Adapters | `twz` | F-15s Could Carry A Whopping 70 Laser-Guided Rockets With New Adapters | CORRECT MERGE | Exact same-source duplicate. |
