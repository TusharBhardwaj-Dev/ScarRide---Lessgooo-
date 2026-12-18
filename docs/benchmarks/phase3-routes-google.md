# Route benchmark: Valhalla vs Google

Run 2026-12-18T04:37:24.435Z · 80 car routes in 4 cities · reference: Google Routes (staticDuration, no traffic).
Tolerances were fixed before the first run: [route-tolerance.md](route-tolerance.md).

**Result: FAIL**

| Check | Result | Required | Pass |
|---|---|---|---|
| Route found by both | 80 / 80 | 80 / 80 | yes |
| Distance Δ ≤ 10.0 % | 72.5 % | ≥ 90.0 % | **no** |
| Duration Δ ≤ 20.0 % | 60.0 % | ≥ 80.0 % | **no** |
| Toll-road answer agrees | 90.0 % | ≥ 90.0 % | yes |
| Valhalla p95 latency | 125 ms | ≤ 500 ms | yes |

## By city

| City | Routes | Median distance Δ | Median duration Δ | Toll answer agrees |
|---|---|---|---|---|
| in-dl-ncr | 20 | 3.2 % | 10.5 % | 17 / 20 |
| in-mh-mumbai | 20 | 5.0 % | 27.4 % | 18 / 20 |
| in-ka-bengaluru | 20 | 4.2 % | 19.6 % | 19 / 20 |
| in-tn-chennai | 20 | 2.9 % | 12.5 % | 18 / 20 |

## Every route

| Route | From → To | Ours km | Ours min | Ours toll | Distance within 10.0 % | Duration within 20.0 % | Toll agrees |
|---|---|---|---|---|---|---|---|
| in-dl-ncr-01 | Connaught Place → India Gate | 4.2 | 12 | no | **no** | yes | yes |
| in-dl-ncr-02 | New Delhi Railway Station → IGI Airport T3 | 21.8 | 43 | no | yes | yes | yes |
| in-dl-ncr-03 | Rajiv Chowk → Noida Sector 18 | 17.0 | 27 | no | yes | yes | yes |
| in-dl-ncr-04 | Kashmere Gate ISBT → Gurugram Cyber City | 30.1 | 56 | no | yes | yes | yes |
| in-dl-ncr-05 | Hauz Khas → Nehru Place | 6.8 | 17 | no | yes | yes | yes |
| in-dl-ncr-06 | Dwarka Sector 21 → Rohini Sector 18 | 39.2 | 74 | yes | yes | **no** | yes |
| in-dl-ncr-07 | Lajpat Nagar → Vaishali, Ghaziabad | 17.7 | 28 | no | yes | yes | **no** |
| in-dl-ncr-08 | AIIMS → Faridabad Sector 15 | 37.2 | 49 | no | yes | yes | yes |
| in-dl-ncr-09 | HUDA City Centre, Gurugram → Manesar | 22.8 | 31 | yes | yes | yes | yes |
| in-dl-ncr-10 | IGI Airport T3 → Golf Course Road, Gurugram | 17.7 | 38 | no | yes | **no** | **no** |
| in-dl-ncr-11 | Chandni Chowk → Karol Bagh | 4.7 | 13 | no | **no** | **no** | yes |
| in-dl-ncr-12 | Noida Sector 62 → Pari Chowk, Greater Noida | 46.9 | 46 | no | **no** | yes | yes |
| in-dl-ncr-13 | Anand Vihar ISBT → Raj Nagar Extension | 15.3 | 33 | no | yes | yes | yes |
| in-dl-ncr-14 | Saket → Vasant Kunj | 9.0 | 18 | no | yes | **no** | yes |
| in-dl-ncr-15 | Janakpuri → Pitampura | 14.0 | 33 | no | yes | yes | yes |
| in-dl-ncr-16 | Okhla → Noida Film City | 11.8 | 24 | no | **no** | yes | yes |
| in-dl-ncr-17 | Sohna Road, Gurugram → Mehrauli | 26.3 | 40 | no | yes | **no** | **no** |
| in-dl-ncr-18 | Mayur Vihar Phase 1 → Connaught Place | 12.0 | 21 | no | **no** | yes | yes |
| in-dl-ncr-19 | Narela → Rajouri Garden | 31.4 | 61 | no | yes | yes | yes |
| in-dl-ncr-20 | Indirapuram → Pilkhuwa | 33.3 | 48 | yes | yes | yes | yes |
| in-mh-mumbai-01 | CSMT → Gateway of India | 2.3 | 6 | no | **no** | **no** | yes |
| in-mh-mumbai-02 | CSMT → Mumbai Airport T2 | 28.4 | 31 | yes | yes | **no** | yes |
| in-mh-mumbai-03 | Bandra station → Worli | 7.5 | 9 | yes | yes | **no** | yes |
| in-mh-mumbai-04 | Andheri station → Powai | 10.6 | 22 | no | **no** | **no** | yes |
| in-mh-mumbai-05 | Dadar → Thane station | 26.6 | 45 | yes | yes | yes | yes |
| in-mh-mumbai-06 | Churchgate → Vashi | 29.7 | 37 | yes | yes | **no** | yes |
| in-mh-mumbai-07 | Sewri → Ulwe | 31.5 | 39 | yes | **no** | yes | yes |
| in-mh-mumbai-08 | Borivali → Goregaon | 7.8 | 19 | no | yes | **no** | yes |
| in-mh-mumbai-09 | Kurla → Bandra Kurla Complex | 2.6 | 8 | no | **no** | yes | yes |
| in-mh-mumbai-10 | Ghatkopar → Chembur | 6.2 | 14 | no | **no** | **no** | yes |
| in-mh-mumbai-11 | Malad → Juhu | 12.6 | 30 | no | **no** | **no** | yes |
| in-mh-mumbai-12 | Mulund → Airoli | 8.8 | 17 | no | yes | **no** | **no** |
| in-mh-mumbai-13 | Panvel → CBD Belapur | 12.1 | 17 | yes | yes | **no** | yes |
| in-mh-mumbai-14 | Dahisar → Mira Road | 5.8 | 14 | no | **no** | **no** | **no** |
| in-mh-mumbai-15 | Lower Parel → SEEPZ, Andheri East | 24.8 | 34 | yes | **no** | **no** | yes |
| in-mh-mumbai-16 | Ghodbunder Road, Thane → Thane station | 7.2 | 17 | no | **no** | **no** | yes |
| in-mh-mumbai-17 | Vashi → Panvel | 20.8 | 26 | yes | yes | **no** | yes |
| in-mh-mumbai-18 | Nariman Point → Bandra Kurla Complex | 21.9 | 24 | yes | yes | **no** | yes |
| in-mh-mumbai-19 | Sion → Kharghar | 27.7 | 32 | yes | yes | **no** | yes |
| in-mh-mumbai-20 | Wadala → Kalyan | 48.3 | 65 | yes | yes | **no** | yes |
| in-ka-bengaluru-01 | KSR Bengaluru station → MG Road | 6.0 | 15 | no | yes | **no** | yes |
| in-ka-bengaluru-02 | KSR Bengaluru station → Kempegowda Airport | 35.7 | 63 | yes | yes | yes | yes |
| in-ka-bengaluru-03 | Koramangala → Electronic City | 13.5 | 18 | yes | yes | **no** | yes |
| in-ka-bengaluru-04 | Whitefield → Indiranagar | 15.2 | 33 | no | yes | yes | yes |
| in-ka-bengaluru-05 | Jayanagar → Hebbal | 15.7 | 37 | no | yes | **no** | yes |
| in-ka-bengaluru-06 | Yeshwanthpur → Nelamangala | 19.9 | 20 | yes | **no** | **no** | yes |
| in-ka-bengaluru-07 | Marathahalli → Silk Board | 12.4 | 26 | no | yes | yes | yes |
| in-ka-bengaluru-08 | Banashankari → Kengeri | 10.1 | 19 | no | yes | **no** | yes |
| in-ka-bengaluru-09 | KR Puram → Hoskote | 15.4 | 27 | yes | yes | yes | yes |
| in-ka-bengaluru-10 | Electronic City → Attibele | 18.7 | 33 | no | yes | yes | yes |
| in-ka-bengaluru-11 | Malleshwaram → Bannerghatta Road | 15.9 | 37 | no | yes | **no** | yes |
| in-ka-bengaluru-12 | HSR Layout → Sarjapur | 19.2 | 36 | no | yes | yes | yes |
| in-ka-bengaluru-13 | Rajajinagar → Bidadi | 36.5 | 50 | yes | yes | yes | yes |
| in-ka-bengaluru-14 | Bellandur → Manyata Tech Park | 20.8 | 39 | no | yes | yes | yes |
| in-ka-bengaluru-15 | Yelahanka → Cubbon Park | 17.7 | 38 | no | yes | yes | yes |
| in-ka-bengaluru-16 | Hebbal → Whitefield | 28.1 | 55 | no | **no** | yes | yes |
| in-ka-bengaluru-17 | Jayanagar → Kanakapura Road | 10.0 | 22 | no | yes | **no** | yes |
| in-ka-bengaluru-18 | Peenya → Electronic City | 51.4 | 55 | yes | **no** | yes | yes |
| in-ka-bengaluru-19 | Indiranagar → Kempegowda Airport | 41.1 | 64 | no | yes | yes | **no** |
| in-ka-bengaluru-20 | BTM Layout → Hennur | 27.1 | 48 | no | **no** | yes | yes |
| in-tn-chennai-01 | Chennai Central → Marina Beach | 5.1 | 12 | no | yes | yes | yes |
| in-tn-chennai-02 | Chennai Central → Chennai Airport | 23.9 | 46 | no | **no** | yes | yes |
| in-tn-chennai-03 | T Nagar → Adyar | 8.2 | 21 | no | yes | yes | yes |
| in-tn-chennai-04 | Guindy → Sholinganallur | 16.9 | 39 | no | yes | yes | yes |
| in-tn-chennai-05 | Tambaram → Velachery | 18.8 | 40 | no | **no** | yes | yes |
| in-tn-chennai-06 | Koyambedu → Sriperumbudur | 31.6 | 50 | yes | yes | yes | yes |
| in-tn-chennai-07 | Anna Nagar → Porur | 10.7 | 26 | no | **no** | **no** | yes |
| in-tn-chennai-08 | Mylapore → Thiruvanmiyur | 8.5 | 19 | no | yes | yes | yes |
| in-tn-chennai-09 | Egmore → Perambur | 8.6 | 21 | no | yes | **no** | yes |
| in-tn-chennai-10 | Velachery → Kelambakkam | 27.6 | 50 | no | yes | yes | yes |
| in-tn-chennai-11 | Thiruvanmiyur → Kovalam | 22.9 | 42 | yes | yes | yes | yes |
| in-tn-chennai-12 | Ambattur → Guindy | 19.8 | 48 | no | yes | yes | yes |
| in-tn-chennai-13 | Tambaram → Poonamallee | 29.4 | 32 | yes | **no** | yes | **no** |
| in-tn-chennai-14 | Madhavaram → Koyambedu | 12.9 | 32 | no | yes | yes | yes |
| in-tn-chennai-15 | Royapettah → Nungambakkam | 4.4 | 12 | no | yes | yes | yes |
| in-tn-chennai-16 | Chromepet → Siruseri | 25.1 | 56 | yes | yes | yes | **no** |
| in-tn-chennai-17 | Avadi → Chennai Central | 26.2 | 57 | no | yes | yes | yes |
| in-tn-chennai-18 | Porur → Sholinganallur | 24.3 | 55 | no | yes | yes | yes |
| in-tn-chennai-19 | Washermanpet → Ennore | 13.2 | 25 | no | yes | **no** | yes |
| in-tn-chennai-20 | Pallavaram → Guduvanchery | 18.6 | 32 | no | yes | yes | yes |

_Google values are not stored. Per route only "within tolerance" is kept; differences appear only as medians over 20 routes._