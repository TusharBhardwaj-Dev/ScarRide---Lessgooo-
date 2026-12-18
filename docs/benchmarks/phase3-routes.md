# Route benchmark: Valhalla vs OSRM

Run 2026-12-18T04:40:09.756Z · 80 car routes in 4 cities · reference: OSRM car profile, same OSM data.
Tolerances were fixed before the first run: [route-tolerance.md](route-tolerance.md).

**Result: FAIL**

| Check | Result | Required | Pass |
|---|---|---|---|
| Route found by both | 80 / 80 | 80 / 80 | yes |
| Distance Δ ≤ 10.0 % | 77.5 % | ≥ 90.0 % | **no** |
| Median distance Δ | 2.5 % | ≤ 5.0 % | yes |
| Duration Δ ≤ 25.0 % | 11.3 % | ≥ 80.0 % | **no** |
| Toll-road answer agrees | 91.3 % | ≥ 85.0 % | yes |
| Valhalla p95 latency | 97 ms | ≤ 500 ms | yes |

## By city

| City | Routes | Median distance Δ | Median duration Δ | Our times vs reference (median) | Toll answer agrees |
|---|---|---|---|---|---|
| in-dl-ncr | 20 | 1.5 % | 63.7 % | 63.7 % longer | 19 / 20 |
| in-mh-mumbai | 20 | 3.7 % | 67.2 % | 67.2 % longer | 17 / 20 |
| in-ka-bengaluru | 20 | 3.8 % | 76.8 % | 76.8 % longer | 19 / 20 |
| in-tn-chennai | 20 | 2.5 % | 87.0 % | 87.0 % longer | 18 / 20 |

## Every route

| Route | From → To | Ours km | Ref km | Ours min | Ref min | Ours toll | Ref toll | Distance Δ | Duration Δ |
|---|---|---|---|---|---|---|---|---|---|
| in-dl-ncr-01 | Connaught Place → India Gate | 4.2 | 4.2 | 12 | 6 | no | no | 0.4 % | **111.6 %** |
| in-dl-ncr-02 | New Delhi Railway Station → IGI Airport T3 | 21.8 | 21.3 | 43 | 27 | no | no | 2.5 % | **59.0 %** |
| in-dl-ncr-03 | Rajiv Chowk → Noida Sector 18 | 17.0 | 16.3 | 27 | 17 | no | no | 4.5 % | **63.7 %** |
| in-dl-ncr-04 | Kashmere Gate ISBT → Gurugram Cyber City | 30.1 | 30.0 | 56 | 38 | no | no | 0.4 % | **47.2 %** |
| in-dl-ncr-05 | Hauz Khas → Nehru Place | 6.8 | 6.0 | 17 | 10 | no | no | **13.5 %** | **74.5 %** |
| in-dl-ncr-06 | Dwarka Sector 21 → Rohini Sector 18 | 39.2 | 38.9 | 74 | 33 | yes | yes | 0.8 % | **124.6 %** |
| in-dl-ncr-07 | Lajpat Nagar → Vaishali, Ghaziabad | 17.7 | 17.4 | 28 | 17 | no | no | 1.5 % | **62.4 %** |
| in-dl-ncr-08 | AIIMS → Faridabad Sector 15 | 37.2 | 30.2 | 49 | 28 | no | no | **23.1 %** | **79.3 %** |
| in-dl-ncr-09 | HUDA City Centre, Gurugram → Manesar | 22.8 | 22.9 | 31 | 24 | yes | yes | 0.3 % | **27.8 %** |
| in-dl-ncr-10 | IGI Airport T3 → Golf Course Road, Gurugram | 17.7 | 17.6 | 38 | 25 | no | no | 0.4 % | **56.7 %** |
| in-dl-ncr-11 | Chandni Chowk → Karol Bagh | 4.7 | 4.7 | 13 | 7 | no | no | 0.1 % | **77.6 %** |
| in-dl-ncr-12 | Noida Sector 62 → Pari Chowk, Greater Noida | 46.9 | 36.9 | 46 | 35 | no | no | **27.1 %** | **34.1 %** |
| in-dl-ncr-13 | Anand Vihar ISBT → Raj Nagar Extension | 15.3 | 15.3 | 33 | 19 | no | no | 0.5 % | **69.5 %** |
| in-dl-ncr-14 | Saket → Vasant Kunj | 9.0 | 9.0 | 18 | 12 | no | no | 0.1 % | **51.8 %** |
| in-dl-ncr-15 | Janakpuri → Pitampura | 14.0 | 13.6 | 33 | 17 | no | no | 2.7 % | **92.8 %** |
| in-dl-ncr-16 | Okhla → Noida Film City | 11.8 | 10.8 | 24 | 13 | no | no | 9.2 % | **89.0 %** |
| in-dl-ncr-17 | Sohna Road, Gurugram → Mehrauli | 26.3 | 27.1 | 40 | 33 | no | yes | 3.0 % | 23.3 % |
| in-dl-ncr-18 | Mayur Vihar Phase 1 → Connaught Place | 12.0 | 9.5 | 21 | 11 | no | no | **25.8 %** | **87.5 %** |
| in-dl-ncr-19 | Narela → Rajouri Garden | 31.4 | 31.4 | 61 | 37 | no | no | 0.2 % | **63.5 %** |
| in-dl-ncr-20 | Indirapuram → Pilkhuwa | 33.3 | 33.1 | 48 | 33 | yes | yes | 0.8 % | **44.3 %** |
| in-mh-mumbai-01 | CSMT → Gateway of India | 2.3 | 2.6 | 6 | 4 | no | no | **11.9 %** | **35.5 %** |
| in-mh-mumbai-02 | CSMT → Mumbai Airport T2 | 28.4 | 22.5 | 31 | 26 | yes | no | **26.7 %** | 20.7 % |
| in-mh-mumbai-03 | Bandra station → Worli | 7.5 | 7.4 | 9 | 8 | yes | yes | 1.2 % | 13.1 % |
| in-mh-mumbai-04 | Andheri station → Powai | 10.6 | 8.8 | 22 | 12 | no | no | **19.8 %** | **86.0 %** |
| in-mh-mumbai-05 | Dadar → Thane station | 26.6 | 26.6 | 45 | 23 | yes | yes | 0.1 % | **95.4 %** |
| in-mh-mumbai-06 | Churchgate → Vashi | 29.7 | 29.8 | 37 | 31 | yes | yes | 0.2 % | 19.5 % |
| in-mh-mumbai-07 | Sewri → Ulwe | 31.5 | 26.5 | 39 | 29 | yes | yes | **19.1 %** | **34.4 %** |
| in-mh-mumbai-08 | Borivali → Goregaon | 7.8 | 7.8 | 19 | 8 | no | no | 0.5 % | **120.3 %** |
| in-mh-mumbai-09 | Kurla → Bandra Kurla Complex | 2.6 | 2.2 | 8 | 3 | no | no | **19.3 %** | **176.0 %** |
| in-mh-mumbai-10 | Ghatkopar → Chembur | 6.2 | 4.1 | 14 | 7 | no | no | **52.0 %** | **102.8 %** |
| in-mh-mumbai-11 | Malad → Juhu | 12.6 | 12.5 | 30 | 14 | no | no | 0.5 % | **116.6 %** |
| in-mh-mumbai-12 | Mulund → Airoli | 8.8 | 8.8 | 17 | 10 | no | no | 0.2 % | **67.2 %** |
| in-mh-mumbai-13 | Panvel → CBD Belapur | 12.1 | 12.1 | 17 | 13 | yes | yes | 0.5 % | **28.8 %** |
| in-mh-mumbai-14 | Dahisar → Mira Road | 5.8 | 5.3 | 14 | 6 | no | no | 9.2 % | **131.0 %** |
| in-mh-mumbai-15 | Lower Parel → SEEPZ, Andheri East | 24.8 | 19.8 | 34 | 21 | yes | no | **25.3 %** | **60.6 %** |
| in-mh-mumbai-16 | Ghodbunder Road, Thane → Thane station | 7.2 | 7.2 | 17 | 9 | no | no | 0.3 % | **102.4 %** |
| in-mh-mumbai-17 | Vashi → Panvel | 20.8 | 20.5 | 26 | 21 | yes | yes | 1.4 % | 19.7 % |
| in-mh-mumbai-18 | Nariman Point → Bandra Kurla Complex | 21.9 | 20.2 | 24 | 21 | yes | no | 8.3 % | 14.6 % |
| in-mh-mumbai-19 | Sion → Kharghar | 27.7 | 28.8 | 32 | 28 | yes | yes | 3.7 % | 12.1 % |
| in-mh-mumbai-20 | Wadala → Kalyan | 48.3 | 48.2 | 65 | 38 | yes | yes | 0.3 % | **72.4 %** |
| in-ka-bengaluru-01 | KSR Bengaluru station → MG Road | 6.0 | 5.9 | 15 | 9 | no | no | 0.3 % | **81.0 %** |
| in-ka-bengaluru-02 | KSR Bengaluru station → Kempegowda Airport | 35.7 | 35.0 | 63 | 39 | yes | yes | 1.9 % | **62.4 %** |
| in-ka-bengaluru-03 | Koramangala → Electronic City | 13.5 | 14.0 | 18 | 16 | yes | no | 3.8 % | 12.2 % |
| in-ka-bengaluru-04 | Whitefield → Indiranagar | 15.2 | 14.6 | 33 | 16 | no | no | 4.4 % | **105.3 %** |
| in-ka-bengaluru-05 | Jayanagar → Hebbal | 15.7 | 15.7 | 37 | 20 | no | no | 0.1 % | **88.1 %** |
| in-ka-bengaluru-06 | Yeshwanthpur → Nelamangala | 19.9 | 18.1 | 20 | 17 | yes | yes | **10.1 %** | 12.9 % |
| in-ka-bengaluru-07 | Marathahalli → Silk Board | 12.4 | 13.0 | 26 | 18 | no | no | 4.6 % | **45.8 %** |
| in-ka-bengaluru-08 | Banashankari → Kengeri | 10.1 | 10.1 | 19 | 13 | no | no | 0.3 % | **41.6 %** |
| in-ka-bengaluru-09 | KR Puram → Hoskote | 15.4 | 14.9 | 27 | 15 | yes | yes | 3.1 % | **83.0 %** |
| in-ka-bengaluru-10 | Electronic City → Attibele | 18.7 | 17.7 | 33 | 19 | no | no | 6.1 % | **76.8 %** |
| in-ka-bengaluru-11 | Malleshwaram → Bannerghatta Road | 15.9 | 16.1 | 37 | 19 | no | no | 1.2 % | **94.3 %** |
| in-ka-bengaluru-12 | HSR Layout → Sarjapur | 19.2 | 19.4 | 36 | 27 | no | no | 1.0 % | **34.0 %** |
| in-ka-bengaluru-13 | Rajajinagar → Bidadi | 36.5 | 31.6 | 50 | 33 | yes | yes | **15.5 %** | **49.2 %** |
| in-ka-bengaluru-14 | Bellandur → Manyata Tech Park | 20.8 | 20.3 | 39 | 28 | no | no | 2.5 % | **42.2 %** |
| in-ka-bengaluru-15 | Yelahanka → Cubbon Park | 17.7 | 18.3 | 38 | 23 | no | no | 3.2 % | **66.7 %** |
| in-ka-bengaluru-16 | Hebbal → Whitefield | 28.1 | 23.0 | 55 | 28 | no | no | **21.9 %** | **95.8 %** |
| in-ka-bengaluru-17 | Jayanagar → Kanakapura Road | 10.0 | 9.8 | 22 | 11 | no | no | 1.5 % | **108.1 %** |
| in-ka-bengaluru-18 | Peenya → Electronic City | 51.4 | 46.9 | 55 | 38 | yes | yes | 9.6 % | **44.9 %** |
| in-ka-bengaluru-19 | Indiranagar → Kempegowda Airport | 41.1 | 35.2 | 64 | 36 | no | no | **16.6 %** | **78.2 %** |
| in-ka-bengaluru-20 | BTM Layout → Hennur | 27.1 | 17.1 | 48 | 22 | no | no | **58.3 %** | **121.0 %** |
| in-tn-chennai-01 | Chennai Central → Marina Beach | 5.1 | 5.1 | 12 | 7 | no | no | 0.5 % | **75.7 %** |
| in-tn-chennai-02 | Chennai Central → Chennai Airport | 23.9 | 21.9 | 46 | 24 | no | no | 9.3 % | **94.3 %** |
| in-tn-chennai-03 | T Nagar → Adyar | 8.2 | 8.6 | 21 | 13 | no | no | 4.5 % | **62.5 %** |
| in-tn-chennai-04 | Guindy → Sholinganallur | 16.9 | 16.1 | 39 | 20 | no | no | 4.5 % | **97.0 %** |
| in-tn-chennai-05 | Tambaram → Velachery | 18.8 | 17.0 | 40 | 22 | no | no | **10.6 %** | **78.1 %** |
| in-tn-chennai-06 | Koyambedu → Sriperumbudur | 31.6 | 31.5 | 50 | 27 | yes | yes | 0.1 % | **82.1 %** |
| in-tn-chennai-07 | Anna Nagar → Porur | 10.7 | 10.7 | 26 | 12 | no | no | 0.3 % | **111.2 %** |
| in-tn-chennai-08 | Mylapore → Thiruvanmiyur | 8.5 | 8.4 | 19 | 10 | no | no | 0.4 % | **94.6 %** |
| in-tn-chennai-09 | Egmore → Perambur | 8.6 | 8.8 | 21 | 10 | no | no | 2.1 % | **112.8 %** |
| in-tn-chennai-10 | Velachery → Kelambakkam | 27.6 | 26.5 | 50 | 27 | no | yes | 4.3 % | **85.3 %** |
| in-tn-chennai-11 | Thiruvanmiyur → Kovalam | 22.9 | 22.7 | 42 | 23 | yes | yes | 0.6 % | **83.4 %** |
| in-tn-chennai-12 | Ambattur → Guindy | 19.8 | 20.3 | 48 | 21 | no | no | 2.5 % | **130.4 %** |
| in-tn-chennai-13 | Tambaram → Poonamallee | 29.4 | 20.0 | 32 | 20 | yes | no | **47.1 %** | **60.6 %** |
| in-tn-chennai-14 | Madhavaram → Koyambedu | 12.9 | 14.1 | 32 | 15 | no | no | 8.5 % | **114.7 %** |
| in-tn-chennai-15 | Royapettah → Nungambakkam | 4.4 | 4.4 | 12 | 6 | no | no | 0.3 % | **98.0 %** |
| in-tn-chennai-16 | Chromepet → Siruseri | 25.1 | 23.9 | 56 | 30 | yes | yes | 5.3 % | **87.0 %** |
| in-tn-chennai-17 | Avadi → Chennai Central | 26.2 | 26.1 | 57 | 25 | no | no | 0.2 % | **122.9 %** |
| in-tn-chennai-18 | Porur → Sholinganallur | 24.3 | 24.7 | 55 | 30 | no | no | 1.8 % | **86.5 %** |
| in-tn-chennai-19 | Washermanpet → Ennore | 13.2 | 12.9 | 25 | 14 | no | no | 2.5 % | **76.2 %** |
| in-tn-chennai-20 | Pallavaram → Guduvanchery | 18.6 | 18.6 | 32 | 21 | no | no | 0.3 % | **49.8 %** |

