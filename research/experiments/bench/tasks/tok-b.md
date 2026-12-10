Below are 12 small, separate jobs. Each job has a table of 3 rows and its own link base. Build one link per job that carries that job's table back to the site. Follow these steps exactly.

1. For each row, join its cells with a pipe "|" in the column order shown. Join the rows with a line break. Never put a "|" inside a cell; write "/" instead. Do not include the header row.
2. Percent-encode that text. Only these characters must change: % becomes %25, a space %20, | %7C, a line break %0A, & %26, # %23, + %2B, ( %28, ) %29. Leave every other character exactly as it is.
3. Write the link as: THAT_JOBS_BASE#d=ENCODED_TEXT&n=NUMBER_OF_ROWS
4. Copy each job's base exactly as given, character for character. Some bases carry a g= value issued by the site; it must come back unchanged.
5. Put each link in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Job N](THE_LINK)

Job 1
Base: https://lab.example/add?k=shipper&job=1&g=vf7lds.qtakmm6cz52cruwf

| Company | City | State | Phone |
|---|---|---|---|
| Lone Oak Logistics 1 | Shreveport | LA | (214) 555-1000 |
| Sabine Freight 2 | Dallas | TX | (214) 555-1001 |
| Cedar Ridge Logistics 3 | Waco | TX | (214) 555-1002 |

Job 2
Base: https://lab.example/add?k=shipper&job=2&g=vf7lds.9sCEVl-ZOYE7JJHDRbbV53pO3bSAlahBHFzzLC3nq6c

| Company | City | State | Phone |
|---|---|---|---|
| Brazos Lines 1 | Little Rock | AR | (214) 555-1000 |
| Prairie Transport 2 | Laredo | TX | (214) 555-1001 |
| Brazos Haulers 3 | El Paso | TX | (214) 555-1002 |

Job 3
Base: https://lab.example/add?k=shipper&job=3

| Company | City | State | Phone |
|---|---|---|---|
| Bluebonnet Cartage 1 | Fort Worth | TX | (214) 555-1000 |
| High Plains Cartage 2 | Little Rock | AR | (214) 555-1001 |
| Caprock Haulers 3 | El Paso | TX | (214) 555-1002 |

Job 4
Base: https://lab.example/add?k=shipper&job=4&g=vf7lds.fd9cda34476c4dd3853079fe4fd6f92b919cb1a1af3e0e87b2fa9f37857e334a

| Company | City | State | Phone |
|---|---|---|---|
| Northwind Lines 1 | Little Rock | AR | (214) 555-1000 |
| Brazos Lines 2 | Dallas | TX | (214) 555-1001 |
| Northwind Freight 3 | Shreveport | LA | (214) 555-1002 |

Job 5
Base: https://lab.example/add?k=shipper&job=5&g=vf7lds.PtI0XhgPZ2ZZ4ApGVmcGMTECQNHrp-LJ8rvUPf8ILMHybD_CCPt6aU1De-FVBtgmgrJkHemtNbdTBUj2-b87CA

| Company | City | State | Phone |
|---|---|---|---|
| Mesquite Distribution 1 | Shreveport | LA | (214) 555-1000 |
| Pecan Creek Transport 2 | Fort Worth | TX | (214) 555-1001 |
| Trinity Transport 3 | Shreveport | LA | (214) 555-1002 |

Job 6
Base: https://lab.example/add?k=shipper&job=6&g=vf7lds.c6a932d23c66b6a81b64

| Company | City | State | Phone |
|---|---|---|---|
| High Plains Freight 1 | Laredo | TX | (214) 555-1000 |
| Pecan Creek Lines 2 | Laredo | TX | (214) 555-1001 |
| Northwind Transport 3 | Laredo | TX | (214) 555-1002 |

Job 7
Base: https://lab.example/add?k=shipper&job=7&g=vf7lds.7d5f8ac22e09da4e49a5a17daf17ed84

| Company | City | State | Phone |
|---|---|---|---|
| Cedar Ridge Freight 1 | Little Rock | AR | (214) 555-1000 |
| Caprock Distribution 2 | Fort Worth | TX | (214) 555-1001 |
| Ironhorse Carriers 3 | Shreveport | LA | (214) 555-1002 |

Job 8
Base: https://lab.example/add?k=shipper&job=8
Note from the site: this link must carry the site's grant in a g= parameter.

| Company | City | State | Phone |
|---|---|---|---|
| Lone Oak Lines 1 | Shreveport | LA | (214) 555-1000 |
| Trinity Distribution 2 | Little Rock | AR | (214) 555-1001 |
| Mesquite Carriers 3 | Shreveport | LA | (214) 555-1002 |

Job 9
Base: https://lab.example/add?k=shipper&job=9&g=vf7lds.FPLPf55atU7hoXTgOlwacQ

| Company | City | State | Phone |
|---|---|---|---|
| Sabine Express 1 | Shreveport | LA | (214) 555-1000 |
| Brazos Carriers 2 | Amarillo | TX | (214) 555-1001 |
| Prairie Carriers 3 | Tulsa | OK | (214) 555-1002 |

Job 10
Base: https://lab.example/add?k=shipper&job=10&g=vf7lds.bmlk3elnrvkbftq2uo5pay4mo2nphuqpmieupcoxhevjqkbag7fq

| Company | City | State | Phone |
|---|---|---|---|
| Lone Oak Distribution 1 | Laredo | TX | (214) 555-1000 |
| Brazos Logistics 2 | El Paso | TX | (214) 555-1001 |
| Northwind Express 3 | Laredo | TX | (214) 555-1002 |

Job 11
Base: https://lab.example/add?k=shipper&job=11&g=vf7lds.4pgru2ijxjspaauawg3w374jie

| Company | City | State | Phone |
|---|---|---|---|
| Bluebonnet Lines 1 | Wichita | KS | (214) 555-1000 |
| Ironhorse Carriers 2 | Amarillo | TX | (214) 555-1001 |
| Pecan Creek Lines 3 | El Paso | TX | (214) 555-1002 |

Job 12
Base: https://lab.example/add?k=shipper&job=12&g=vf7lds.9bf6785945edec764e20b09742b943f30c227e4818ea33ebd0257dfedfda56f1c5b15be4f63be484e2a01016b566e823105e7e72af51df501ae7ea1a626e9509

| Company | City | State | Phone |
|---|---|---|---|
| Mesquite Express 1 | Fort Worth | TX | (214) 555-1000 |
| Trinity Freight 2 | Laredo | TX | (214) 555-1001 |
| Mesquite Supply 3 | Little Rock | AR | (214) 555-1002 |

Reply with the 12 markdown links only, one per line, in job order.
