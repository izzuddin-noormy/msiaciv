// Bahasa Malaysia / English for msiaciv. Default: Bahasa Malaysia.
//
// The usaciv UI builds its text in ~40 modules, so rather than threading a t() call through all of them this module
// translates what reaches the screen:
//   * DOM: every text node and the title / aria-label / placeholder / alt attributes, kept up to date by a
//     MutationObserver as panels open and tooltips change;
//   * Canvas: CanvasRenderingContext2D.fillText / strokeText / measureText (banner badges, plaques, legends).
// Translation is sentence by sentence: a sentence in SENTENCES is replaced whole; a short one (≤ 110 chars) is
// translated phrase by phrase (PHRASES, longest first, whole words) after the pattern RULES; a long sentence with no
// whole translation stays in English (mostly publisher descriptions in the Almanac's Sources).
// Proper names are left alone. The choice is kept in localStorage ("msiaciv.lang"); switching reloads the page.

const KEY = "msiaciv.lang";
const stored = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
export const LANG = stored === "en" ? "en" : "ms";
document.documentElement.lang = LANG === "ms" ? "ms" : "en";

export function setLang(l) {
  try { localStorage.setItem(KEY, l); } catch { /* private mode: the switch lasts this page only */ }
  location.reload();
}

// --- whole sentences / texts -----------------------------------------------------------------------------------
const SENTENCES = {
  "An AI-generated 3D world, made by World Labs' Atlas from this map's City View.": "Dunia 3D yang dijana AI, dibuat oleh Atlas daripada World Labs berdasarkan Paparan Bandar peta ini.",
  "It is an artist's impression, not a survey of the real city.": "Ia gambaran artis, bukan tinjauan bandar sebenar.",
  // About / Almanac
  "About this map": "Tentang peta ini",
  "How it's built": "Cara ia dibina",
  "Controls": "Kawalan",
  "Beyond the borders": "Di luar sempadan",
  "Living standards": "Taraf hidup",
  "Nothing is invented: every tile, city and number comes from Malaysian government open data (data.gov.my and OpenDOSM) plus global base-map data, listed under Sources.":
    "Tiada yang direka: setiap jubin, bandar dan angka datang daripada data terbuka kerajaan Malaysia (data.gov.my dan OpenDOSM) serta data peta asas global, yang disenaraikan di bawah Sumber.",
  "This is the real Malaysia in an open data visualiser.": "Inilah Malaysia yang sebenar dalam sebuah visualisasi data terbuka.",
  "It is a port of Andrej Karpathy's usaciv.": "Ia diadaptasi daripada usaciv karya Andrej Karpathy.",
  "Terrain comes from elevation samples inside each hex.": "Rupa bumi datang daripada sampel ketinggian di dalam setiap heks.",
  "Their numbers cover the whole district or conurbation, not just the town.": "Angkanya meliputi seluruh daerah atau konurbasi, bukan pekan itu sahaja.",
  "Each administrative district is a city, named after its main town.": "Setiap daerah pentadbiran ialah sebuah bandar, dinamakan sempena pekan utamanya.",
  "Districts whose towns form one continuous built-up area are merged into one conurbation: Greater Kuala Lumpur (Klang Valley: Kuala Lumpur, Petaling, Gombak, Hulu Langat, Klang, Sepang, Putrajaya), Penang (George Town and Seberang Perai), Johor Bahru (with Kulai) and Kota Kinabalu (with Penampang and Putatan).":
    "Daerah yang pekannya membentuk satu kawasan terbina yang bersambung digabungkan menjadi satu konurbasi: Kuala Lumpur Raya (Lembah Klang: Kuala Lumpur, Petaling, Gombak, Hulu Langat, Klang, Sepang, Putrajaya), Pulau Pinang (George Town dan Seberang Perai), Johor Bahru (bersama Kulai) dan Kota Kinabalu (bersama Penampang dan Putatan).",
  "Drag or arrow keys / WASD to pan · scroll, +/– or double-click to zoom · click a city or a state to open it · / or ⌘K to search · L to cycle lenses · R to show or hide resources · ? for all shortcuts · Esc to close.":
    "Seret atau kekunci anak panah / WASD untuk menggerakkan peta · skrol, +/– atau klik dua kali untuk zum · klik bandar atau negeri untuk membukanya · / atau ⌘K untuk mencari · L untuk menukar kanta · R untuk menunjuk atau menyembunyikan sumber · ? untuk semua pintasan · Esc untuk menutup.",
  "The address bar always holds a link to what you're looking at (lens, selection and view); use Share to copy it or to download a picture.":
    "Bar alamat sentiasa menyimpan pautan kepada apa yang anda lihat (kanta, pilihan dan paparan); gunakan Kongsi untuk menyalinnya atau memuat turun gambar.",
  "Foreign land (Thailand, Indonesia, Singapore, Brunei and the Philippines) is drawn under a light fog: it is shown for context and not mapped in detail.":
    "Tanah asing (Thailand, Indonesia, Singapura, Brunei dan Filipina) dilukis di bawah kabus nipis: ia ditunjukkan sebagai konteks dan tidak dipetakan secara terperinci.",
  "Civilization's yields mapped onto real measures.": "Hasil ala Civilization dipadankan dengan ukuran sebenar.",
  "Gold is GDP: output per year, counted where the work is done.": "Emas ialah KDNK: keluaran setahun, dikira di tempat kerja dilakukan.",
  "Food, Production and Services count workers by sector, estimated from DOSM's sector GDP and output per worker (DOSM does not publish employment by sector below the state).":
    "Makanan, Pengeluaran dan Perkhidmatan mengira pekerja mengikut sektor, dianggarkan daripada KDNK sektor dan keluaran per pekerja DOSM (DOSM tidak menerbitkan guna tenaga mengikut sektor di bawah peringkat negeri).",
  "Science counts teachers and lecturers.": "Sains mengira guru dan pensyarah.",
  "Unemployment = unemployed ÷ labour force (Labour Force Survey).": "Pengangguran = penganggur ÷ tenaga buruh (Survei Tenaga Buruh).",
  "Income is the median gross monthly household income from the Household Income & Expenditure Survey; poverty is the share of households below the Poverty Line Income.":
    "Pendapatan ialah pendapatan kasar bulanan isi rumah median daripada Survei Pendapatan & Perbelanjaan Isi Rumah; kemiskinan ialah peratusan isi rumah di bawah Pendapatan Garis Kemiskinan.",
  "Click any land hex without a city to open its state.": "Klik mana-mana heks darat tanpa bandar untuk membuka negerinya.",
  "Greater Kuala Lumpur spans W.P. Kuala Lumpur, Selangor and Putrajaya and is listed under each, with its whole-conurbation numbers.":
    "Kuala Lumpur Raya merangkumi W.P. Kuala Lumpur, Selangor dan Putrajaya dan disenaraikan di bawah setiap satu, dengan angka seluruh konurbasi.",
  "The legend shows how many hexes fall at each value.": "Petunjuk menunjukkan bilangan heks pada setiap nilai.",
  "Hover or drag on it to show only that range on the map.": "Tuding atau seret padanya untuk menunjukkan julat itu sahaja di peta.",
  "Values are averaged over the districts in a hex, weighted by population.": "Nilai dipuratakan bagi daerah dalam sesebuah heks, diwajarkan mengikut penduduk.",
  "Each hex is sampled at 7 points.": "Setiap heks disampel pada 7 titik.",
  "A district covering some of them is assumed to cover that share of the hex.": "Daerah yang meliputi sebahagian titik itu dianggap meliputi bahagian heks yang sama.",
  "Districts too small for any sample (Putrajaya) are added to their own hex.": "Daerah yang terlalu kecil untuk mana-mana sampel (Putrajaya) ditambah ke heksnya sendiri.",
  // Yields
  "Workers in agriculture, forestry & fishing (incl. oil palm and rubber estates).": "Pekerja dalam pertanian, perhutanan & perikanan (termasuk estet kelapa sawit dan getah).",
  "Estimated: sector GDP ÷ DOSM output per worker in the state, scaled to the Labour Force Survey's employed persons.":
    "Anggaran: KDNK sektor ÷ keluaran per pekerja DOSM di negeri itu, diskalakan kepada penduduk bekerja Survei Tenaga Buruh.",
  "Workers in manufacturing, construction and mining (incl. oil & gas).": "Pekerja dalam pembuatan, pembinaan dan perlombongan (termasuk minyak & gas).",
  "Estimated the same way as Food.": "Dianggarkan dengan cara yang sama seperti Makanan.",
  "Gross domestic product per year in ringgit at constant 2015 prices, counted where the work is done (DOSM GDP by state and by district).":
    "Keluaran dalam negeri kasar setahun dalam ringgit pada harga malar 2015, dikira di tempat kerja dilakukan (KDNK DOSM mengikut negeri dan daerah).",
  "District GDP is published for 2015–2020 only: a district's latest figure is its state's latest GDP in each sector, split by the district's 2020 share of that sector.":
    "KDNK daerah hanya diterbitkan bagi 2015–2020: angka terkini sesebuah daerah ialah KDNK terkini negerinya bagi setiap sektor, dibahagikan mengikut bahagian daerah itu dalam sektor tersebut pada 2020.",
  "W.P. Putrajaya is inside W.P. Kuala Lumpur in DOSM's GDP tables.": "W.P. Putrajaya termasuk dalam W.P. Kuala Lumpur dalam jadual KDNK DOSM.",
  "School teachers in government primary and secondary schools (MOE) plus academic staff of the public universities (MOHE), counted where they teach.":
    "Guru sekolah rendah dan menengah kerajaan (KPM) serta staf akademik universiti awam (KPT), dikira di tempat mereka mengajar.",
  "Workers in the services sector: trade, transport, finance, tourism, education, health and government.": "Pekerja dalam sektor perkhidmatan: perdagangan, pengangkutan, kewangan, pelancongan, pendidikan, kesihatan dan kerajaan.",
  "Click for the report.": "Klik untuk laporan.",
  "Workers in the services sector: trade, transport, finance, tourism, education, health and government.": "Pekerja dalam sektor perkhidmatan: perdagangan, pengangkutan, kewangan, pelancongan, pendidikan, kesihatan dan kerajaan.",
  "Households with electricity.": "Isi rumah yang mendapat bekalan elektrik.",
  "Households with piped water.": "Isi rumah yang mendapat bekalan air paip.",
  "Share of households below the poverty line income (absolute poverty).": "Peratusan isi rumah di bawah pendapatan garis kemiskinan (kemiskinan mutlak).",
  "Life expectancy at birth, both sexes.": "Jangka hayat semasa lahir, kedua-dua jantina.",
  "From 5-year age groups.": "Daripada kumpulan umur 5 tahun.",
  "Gini coefficient of household income (0 = equal).": "Pekali Gini pendapatan isi rumah (0 = sama rata).",
  "Malay and other Bumiputera, of all residents incl. non-citizens.": "Melayu dan Bumiputera lain, daripada semua penduduk termasuk bukan warganegara.",
  "Rolled up from districts as a population-weighted mean.": "Digabung daripada daerah sebagai min berwajaran penduduk.",
  "Rolled up from districts as a population-weighted mean (an approximation: not the area's own figure).": "Digabung daripada daerah sebagai min berwajaran penduduk (anggaran: bukan angka kawasan itu sendiri).",
  "Indigenous peoples other than Malays: Iban, Kadazan-Dusun, Bidayuh, Bajau, Orang Asli and others.": "Orang asal selain Melayu: Iban, Kadazan-Dusun, Bidayuh, Bajau, Orang Asli dan lain-lain.",
  "Population change 2021–2026 by city and micro area (DOSM population estimates).": "Perubahan penduduk 2021–2026 mengikut bandar dan kawasan mikro (anggaran penduduk DOSM).",
  "Population change 2021–2026 from one vintage of the DOSM population estimates, on today's borders.": "Perubahan penduduk 2021–2026 daripada satu siri anggaran penduduk DOSM, mengikut sempadan semasa.",
  "Residents, citizens and non-citizens (DOSM population estimates).": "Penduduk, warganegara dan bukan warganegara (anggaran penduduk DOSM).",
  "Unemployed ÷ labour force (DOSM Labour Force Survey).": "Penganggur ÷ tenaga buruh (Survei Tenaga Buruh DOSM).",
  // Lens descriptions
  "Colours span the 2nd–98th percentile of hexes; values beyond are drawn at the end colours.": "Warna merangkumi persentil ke-2 hingga ke-98 heks; nilai di luarnya dilukis dengan warna hujung.",
  "Residents per km² of land.": "Penduduk per km² tanah.",
  "Each district's population (DOSM estimates) is spread over its hexes in proportion to how much of the district each hex covers.":
    "Penduduk setiap daerah (anggaran DOSM) diagihkan ke heksnya mengikut bahagian daerah yang diliputi setiap heks.",
  "The largest ethnic group among each hex's residents (DOSM population estimates by district; non-citizens are counted as one group).":
    "Kumpulan etnik terbesar dalam kalangan penduduk setiap heks (anggaran penduduk DOSM mengikut daerah; bukan warganegara dikira sebagai satu kumpulan).",
  "The largest group, not a majority: many districts are mixed.": "Kumpulan terbesar, bukan majoriti: banyak daerah bercampur.",
  "Shown at district level.": "Ditunjukkan pada peringkat daerah.",
  "Median gross monthly household income of the districts in each hex, weighted by population (DOSM Household Income & Expenditure Survey, latest round).":
    "Pendapatan kasar bulanan isi rumah median bagi daerah dalam setiap heks, diwajarkan mengikut penduduk (Survei Pendapatan & Perbelanjaan Isi Rumah DOSM, pusingan terkini).",
  "Share of households whose income is below the Poverty Line Income (DOSM, HIES).": "Peratusan isi rumah yang pendapatannya di bawah Pendapatan Garis Kemiskinan (DOSM, HIES).",
  "Gini coefficient of household income within each district (0 = everyone equal; DOSM, HIES).": "Pekali Gini pendapatan isi rumah dalam setiap daerah (0 = semua sama rata; DOSM, HIES).",
  "Mean monthly household consumption expenditure (DOSM, HIES).": "Min perbelanjaan penggunaan bulanan isi rumah (DOSM, HIES).",
  "Unemployment rate (DOSM Labour Force Survey by district; federal territories and Perlis use the state survey).": "Kadar pengangguran (Survei Tenaga Buruh DOSM mengikut daerah; wilayah persekutuan dan Perlis menggunakan survei negeri).",
  "Median age of residents, interpolated from DOSM's 5-year age groups.": "Umur median penduduk, diinterpolasi daripada kumpulan umur 5 tahun DOSM.",
  "Population change between the first and last years of DOSM's district estimates.": "Perubahan penduduk antara tahun pertama dan terakhir anggaran daerah DOSM.",
  "Non-citizens (foreign workers, students, residents) as a share of all residents (DOSM).": "Bukan warganegara (pekerja asing, pelajar, pemastautin) sebagai peratusan semua penduduk (DOSM).",
  "Crude birth rate (JPN and DOSM vital statistics).": "Kadar kelahiran kasar (perangkaan penting JPN dan DOSM).",
  "Students enrolled in government primary and secondary schools ÷ teachers (MOE).": "Murid berdaftar di sekolah rendah dan menengah kerajaan ÷ guru (KPM).",
  "Where one MOE district office covers two districts, all of it is credited to the first.": "Jika satu pejabat pendidikan daerah KPM meliputi dua daerah, semuanya dikreditkan kepada daerah pertama.",
  "Life expectancy at birth, both sexes (DOSM abridged life tables by district).": "Jangka hayat semasa lahir, kedua-dua jantina (jadual hayat ringkas DOSM mengikut daerah).",
  "Households with access to treated piped water (DOSM, HIES).": "Isi rumah yang mendapat bekalan air paip terawat (DOSM, HIES).",
  "Share of each hex's land covered by trees or mangrove (ESA WorldCover 2021).": "Bahagian tanah setiap heks yang dilitupi pokok atau bakau (ESA WorldCover 2021).",
  "Includes oil palm and rubber estates, which WorldCover counts as tree cover.": "Termasuk estet kelapa sawit dan getah, yang dikira oleh WorldCover sebagai litupan pokok.",
  "Share of each hex's land that is cropland or grassland (ESA WorldCover 2021): paddy, vegetables, young plantations.": "Bahagian tanah setiap heks yang merupakan kawasan tanaman atau padang rumput (ESA WorldCover 2021): sawah padi, sayur-sayuran, ladang muda.",
  "Share of each hex's land that is built up (ESA WorldCover 2021).": "Bahagian tanah setiap heks yang merupakan kawasan terbina (ESA WorldCover 2021).",
  "Share of each hex planted with oil palm, estates and smallholdings together (Descals et al. 2024, 10 m satellite map of 2021).":
    "Bahagian setiap heks yang ditanam dengan kelapa sawit, estet dan pekebun kecil bersama (Descals et al. 2024, peta satelit 10 m bagi 2021).",
  "Of the oil palm in each hex, the share in industrial plantations (estates and land schemes) rather than smallholdings.":
    "Daripada kelapa sawit dalam setiap heks, bahagian yang berada di ladang industri (estet dan skim tanah) dan bukan pekebun kecil.",
  "Hexes with under 10% oil palm are left blank.": "Heks dengan kelapa sawit kurang daripada 10% dibiarkan kosong.",
  "Smallholdings are harder to map from space (about 72% accuracy, against 91% for estates).": "Kebun kecil lebih sukar dipetakan dari angkasa (ketepatan kira-kira 72%, berbanding 91% bagi estet).",
  "Share of each hex planted with rubber (Wang et al. 2023, 10 m satellite map of 2021).": "Bahagian setiap heks yang ditanam dengan getah (Wang et al. 2023, peta satelit 10 m bagi 2021).",
  "Rubber looks much like forest from space: treat this as a good estimate.": "Getah kelihatan seperti hutan dari angkasa: anggap ini sebagai anggaran yang baik.",
  // Panels
  "Workers by sector are estimates from DOSM GDP and productivity.": "Pekerja mengikut sektor ialah anggaran daripada KDNK dan produktiviti DOSM.",
  "The city's specialised districts are in the City View.": "Daerah pengkhususan bandar ada dalam Paparan Bandar.",
  "Workers by sector are estimated from sector GDP ÷ output per worker.": "Pekerja mengikut sektor dianggarkan daripada KDNK sektor ÷ keluaran per pekerja.",
  "Green ×N = this sector's share of jobs is N× Malaysia's share.": "Hijau ×N = bahagian pekerjaan sektor ini ialah N× bahagian Malaysia.",
  "Estimated: sector GDP ÷ output per worker, scaled to employed persons.": "Anggaran: KDNK sektor ÷ keluaran per pekerja, diskalakan kepada penduduk bekerja.",
  "Palm oil mills at their published coordinates, labelled with their owner group": "Kilang sawit di koordinat yang diterbitkan, dilabel dengan kumpulan pemiliknya",
  "World Heritage sites, national parks, research universities and landmarks": "Tapak Warisan Dunia, taman negara, universiti penyelidikan dan mercu tanda",
  "Expressways and major roads (Natural Earth, as map art)": "Lebuh raya dan jalan utama (Natural Earth, sebagai seni peta)",
  "KTM and Sabah railway lines (Natural Earth, as map art)": "Landasan KTM dan kereta api Sabah (Natural Earth, sebagai seni peta)",
  "What every number means and where it comes from": "Maksud setiap angka dan dari mana ia datang",
  "Search towns & states": "Cari bandar & negeri",
  "Search cities and states (/ or Ctrl K)": "Cari bandar dan negeri (/ atau Ctrl K)",
  "Share: copy a link or download an image": "Kongsi: salin pautan atau muat turun imej",
  "Keyboard and mouse help": "Bantuan papan kekunci dan tetikus",
  "Greater Kuala Lumpur": "Kuala Lumpur Raya",
  "Greater Johor Bahru": "Johor Bahru Raya",
  "Greater Kota Kinabalu": "Kota Kinabalu Raya",
  "Penang (George Town–Seberang Perai)": "Pulau Pinang (George Town–Seberang Perai)",
  "Historic City of Melaka": "Bandar Bersejarah Melaka",
  "Historic City of George Town": "Bandar Bersejarah George Town",
  "Archaeological Heritage of the Lenggong Valley": "Warisan Arkeologi Lembah Lenggong",
  "Petronas Twin Towers": "Menara Berkembar Petronas",
  "Sultan Abdul Samad Building": "Bangunan Sultan Abdul Samad",
  "Batu Caves": "Gua Batu",
  "Kinabalu Park": "Taman Kinabalu",
  "Gunung Mulu National Park": "Taman Negara Gunung Mulu",
  "Niah National Park": "Taman Negara Niah",
  "Taman Negara National Park": "Taman Negara",
  "Endau-Rompin National Park": "Taman Negara Endau-Rompin",
  "Royal Belum State Park": "Taman Negeri Diraja Belum",
  "Danum Valley Conservation Area": "Kawasan Pemuliharaan Lembah Danum",
  "Bako National Park": "Taman Negara Bako",
  "Langkawi UNESCO Global Geopark": "Geopark Global UNESCO Langkawi",
  // Advisors & panels
  "Each advisor opens a dashboard on one part of the real economy.": "Setiap penasihat membuka papan pemuka tentang satu bahagian ekonomi sebenar.",
  "Hover anything to see it on the map; hover the map to find it in the charts; click to drill in.": "Tuding apa sahaja untuk melihatnya di peta; tuding peta untuk mencarinya dalam carta; klik untuk melihat butiran.",
  "Who makes what: GDP by sector and the cities that lead it.": "Siapa menghasilkan apa: KDNK mengikut sektor dan bandar yang menerajuinya.",
  "Incomes, spending, poverty, inequality and work.": "Pendapatan, perbelanjaan, kemiskinan, ketaksamaan dan pekerjaan.",
  "Where people live, where they are moving, how old and how new.": "Di mana rakyat tinggal, ke mana mereka berpindah, berapa umur mereka dan berapa ramai yang baharu.",
  "Teachers, universities and schools.": "Guru, universiti dan sekolah.",
  "Wonders of the land: heritage sites, parks, universities and landmarks.": "Keajaiban tanah air: tapak warisan, taman, universiti dan mercu tanda.",
  "Rainforest, plantations, paddy and city: what covers the country.": "Hutan hujan, ladang, sawah dan bandar: litupan tanah negara.",
  "Advisors: explore the data behind the map": "Penasihat: teroka data di sebalik peta",
  "All sources, files and checksums in the Almanac": "Semua sumber, fail dan checksum dalam Almanak",
  "Circle area = GDP (at the home zoom)": "Luas bulatan = KDNK (pada zum asal)",
  "City economies on the map": "Ekonomi bandar di peta",
  "Close help, search, Almanac, then the panel": "Tutup bantuan, carian, Almanak, kemudian panel",
  "District positions are schematic": "Kedudukan daerah adalah skematik",
  "Farm, forestry and fishing workers": "Pekerja pertanian, perhutanan dan perikanan",
  "Gold is GDP": "Emas ialah KDNK",
  "How districts are chosen": "Cara daerah dipilih",
  "How many districts pass the rule (up to 5).": "Bilangan daerah yang memenuhi syarat (sehingga 5).",
  "Largest group categories: click one to show only it": "Kategori kumpulan terbesar: klik satu untuk menunjukkannya sahaja",
  "Malay and other Bumiputera residents (DOSM)": "Penduduk Melayu dan Bumiputera lain (DOSM)",
  "Map layers: roads, rail, military and more": "Lapisan peta: jalan raya, kereta api dan lain-lain",
  "Median age (DOSM, from 5-year age groups)": "Umur median (DOSM, daripada kumpulan umur 5 tahun)",
  "Number of districts": "Bilangan daerah",
  "On the map each hex of the city shows": "Di peta setiap heks bandar menunjukkan",
  "Open that state": "Buka negeri itu",
  "Open the Almanac": "Buka Almanak",
  "Open the city screen": "Buka skrin bandar",
  "People and land": "Rakyat dan tanah",
  "Wealth and work": "Kekayaan dan pekerjaan",
  "Defense": "Pertahanan",
  "Residents who are not Malaysian citizens (DOSM)": "Penduduk yang bukan warganegara Malaysia (DOSM)",
  "Sites in one of the city's districts.": "Tapak di salah satu daerah bandar.",
  "Mapped sites only.": "Tapak yang dipetakan sahaja.",
  "Specialisation in manufacturing": "Pengkhususan dalam pembuatan",
  "The Science yield": "Hasil Sains",
  "Top industries · where people work": "Industri utama · tempat orang bekerja",
  "Workers estimated from DOSM sector GDP ÷ output per worker.": "Pekerja dianggarkan daripada KDNK sektor DOSM ÷ keluaran per pekerja.",
  "compares a sector's share of jobs with Malaysia's share.": "membandingkan bahagian pekerjaan sesuatu sektor dengan bahagian Malaysia.",
  "The main campus of a public university (MOHE).": "Kampus utama universiti awam (KPT).",
  "Size: its academic staff.": "Saiz: staf akademiknya.",
  "Grey hexes lie outside them.": "Heks kelabu terletak di luarnya.",
  "Click to sort.": "Klik untuk mengisih.",
  "Open the report": "Buka laporan",
  "Explore the data": "Teroka data",
  // Seats, state series, cost of living, rail
  "Median monthly salaries & wages of employees in each state, in constant prices (DOSM Salaries & Wages Survey).": "Gaji & upah bulanan median pekerja di setiap negeri, pada harga malar (Survei Gaji & Upah DOSM).",
  "Doctors per 10,000 residents in each state (Ministry of Health staff ÷ DOSM population).": "Doktor bagi setiap 10,000 penduduk di setiap negeri (kakitangan Kementerian Kesihatan ÷ penduduk DOSM).",
  "Deaths per 1,000 people in each state (DOSM vital statistics).": "Kematian bagi setiap 1,000 penduduk di setiap negeri (perangkaan penting DOSM).",
  "Older populations have higher rates.": "Penduduk yang lebih tua mempunyai kadar yang lebih tinggi.",
  "Share of living quarters supplied with treated water in each state (SPAN / DOSM).": "Peratusan tempat kediaman yang dibekalkan air terawat di setiap negeri (SPAN / DOSM).",
  "What a fixed basket of 20 everyday foods and groceries costs in each district (PriceCatcher, KPDN; district median prices in June).": "Kos sebakul tetap 20 barangan makanan dan runcit harian di setiap daerah (PriceCatcher, KPDN; harga median daerah pada bulan Jun).",
  "Each hex shows the seats it covers, weighted by population.": "Setiap heks menunjukkan kerusi yang diliputinya, diwajarkan mengikut penduduk.",
  "The seat boundaries appear with this lens: point at a seat for its own figures.": "Sempadan kerusi dipaparkan bersama kanta ini: tuding kerusi untuk melihat angkanya sendiri.",
  "Average daily trips between Klang Valley rail stations (Rapid Rail and KTM Komuter)": "Purata perjalanan sehari antara stesen rel Lembah Klang (Rapid Rail dan KTM Komuter)",
};

// --- pattern rules (run before phrases) -------------------------------------------------------------------------
const RULES = [
  [/\b([A-Z][\w'.-]*(?: [A-Z][\w'.-]*)*) District, /g, "Daerah $1, "],
  [/^Open (.+) in the City View(: its districts on the map, citizens, economy, workforce, resources and peers)?/, (m, a, b) => `Buka ${a} dalam Paparan Bandar${b ? ": daerah di peta, warga, ekonomi, tenaga kerja, sumber dan rakan setara" : ""}`],
  [/^Open the (\w+) advisor: charts, tables and the map linked together/, (m, a) => `Buka penasihat ${tr1(a)}: carta, jadual dan peta yang dipautkan bersama`],
  [/^Open the (\w+) advisor/, (m, a) => `Buka penasihat ${tr1(a)}`],
  [/^Open advisor: (\w+)/, (m, a) => `Buka penasihat: ${tr1(a)}`],
  [/^Fly to (.+)$/, "Terbang ke $1"],
  [/^Open (.+?)( \(.*\))?$/, (m, a, b) => `Buka ${tr1(a)}${b || ""}`],
  [/^([\d.,]+%) of residents here, ([\d.,]+%) nationally: ([\d.,]+)× the Malaysian share\.?$/, "$1 penduduk di sini, $2 di peringkat nasional: $3× bahagian Malaysia."],
  [/^Location quotient: (?:the city's share of workers in these sectors|this share|the city's share of jobs) is ([\d.,]+)× the Malaysian share\.?$/, "Hasil bahagi letakan: bahagian ini ialah $1× bahagian Malaysia."],
  [/^Location quotient: ([\d.,]+)× the Malaysian share of jobs$/, "Hasil bahagi letakan: $1× bahagian pekerjaan Malaysia"],
  [/^Highlight a range of (.+) values\. Hover or drag; arrow keys move the highlight\. Escape clears it\.$/, (m, a) => `Sorot julat nilai ${tr1(a)}. Tuding atau seret; kekunci anak panah menggerakkan sorotan. Escape untuk mengosongkan.`],
  [/^(.+): use the arrow keys to move between rows and Enter to open one$/, (m, a) => `${tr1(a)}: guna kekunci anak panah untuk bergerak antara baris dan Enter untuk membuka`],
  [/^Scatter plot of ([\d,]+) points: (.+) against (.+)$/, (m, n, a, b) => `Plot selerak ${n} titik: ${tr1(a)} berbanding ${tr1(b)}`],
  [/Rolled up from districts as a population-weighted mean \(an approximation: not the area's own figure\)\./, "Digabung daripada daerah sebagai min berwajaran penduduk (anggaran: bukan angka kawasan itu sendiri)."],
  [/Rolled up from districts as a population-weighted mean\./, "Digabung daripada daerah sebagai min berwajaran penduduk."],
  [/Blank where DOSM left the area out of that table\./, "Kosong jika DOSM tidak memasukkan kawasan itu dalam jadual tersebut."],
  [/Includes an estimate for small districts whose figure DOSM withholds\./, "Termasuk anggaran bagi daerah kecil yang angkanya tidak didedahkan DOSM."],
  [/Rounds to no figure\./, "Dibundarkan kepada sifar."],
  [/^(.+): ([\d.,]+[KMB]?) workers \(estimated; (\d{4}); Malaysia ([\d.,]+%)\)$/, (m, a, n, y, p) => `${tr1(a)}: ${n} pekerja (anggaran; ${y}; Malaysia ${p})`],
  [/^(.+): (RM[\d.,]+[KMBT]?) \(([\d.,]+%) of the city's GDP; Malaysia ([\d.,]+%)\)\.?/, (m, a, v, p, q) => `${tr1(a)}: ${v} (${p} daripada KDNK bandar; Malaysia ${q}).`],
  [/^Population change (\d{4})–(\d{4})/, "Perubahan penduduk $1–$2"],
  [/^(.+): ([\d.,]+%) in Malaysia\.$/, (m, a, p) => `${tr1(a)}: ${p} di Malaysia.`],
  [/^(Food|Production|Gold \(GDP\)|Gold|Science|Services|Population|Unemployment rate): ([^.]+(?:\.\d+[^.]*)?)\. Open the report$/, (m, a, v) => `${tr1(a)}: ${v}. Buka laporan`],
  [/^Share of jobs is ([\d.,]+)× the Malaysian share$/, "Bahagian pekerjaan ialah $1× bahagian Malaysia"],
  [/^(.+) \((.+)\)\. Click to sort\.$/, (m, a, b) => `${tr1(a)} (${tr1(b)}). Klik untuk mengisih.`],
  [/^Hex map of Malaysia, coloured by the (.+) lens$/, (m, a) => `Peta heks Malaysia, diwarnakan mengikut kanta ${tr1(a)}`],
  [/^Related measure, not this total: (.+?)\.?$/, (m, a) => `Ukuran berkaitan, bukan jumlah ini: ${a.split(", ").map(tr1).join(", ")}.`],
  [/^(.+), of all residents\.$/, (m, a) => `${tr1(a)}, daripada semua penduduk.`],
  [/^of ([\d,]+) cities · (.+) people$/, "daripada $1 bandar · $2 orang"],
  [/^([\d.,]+%) of residents · MY ([\d.,]+%)$/, "$1 penduduk · MY $2"],
  [/^([\d.,]+[KMB]?) employed, ([\d.,]+%) of residents$/, "$1 bekerja, $2 daripada penduduk"],
  [/^([\d.,]+%) of the ([\d.,]+[KMB]?) employed$/, "$1 daripada $2 penduduk bekerja"],
  [/^([\d.,]+%) of people$/, "$1 daripada penduduk"],
  [/^States range from (.+) to (.+)$/, "Negeri berjulat dari $1 hingga $2"],
  [/^(.+) \((\d+)\) is the largest group\.$/, (m, a, n) => `${tr1(a)} (${n}) ialah kumpulan terbesar.`],
  [/^Rank among the (\d+) mapped states \(1 = largest\)$/, "Kedudukan antara $1 negeri yang dipetakan (1 = terbesar)"],
  [/^Map layers \((\d+) of (\d+) on\)$/, "Lapisan peta ($1 daripada $2 dihidupkan)"],
  [/^The industry produces (RM[\d.,]+[KMBT]?) of GDP \((.+)\)$/, "Industri ini menghasilkan $1 KDNK ($2)"],
  [/^About 1 in (\d+) people in the labour force is out of work$/, "Kira-kira 1 daripada $1 orang dalam tenaga buruh menganggur"],
  [/^Population of (.+) by year$/, "Penduduk $1 mengikut tahun"],
  [/^Show (.+) on the map as a lens$/, (m, a) => `Tunjuk ${tr1(a)} di peta sebagai kanta`],
  [/^Cities of ([\d.,]+[KMB]?)\+ people\.$/, "Bandar dengan $1+ penduduk."],
  [/^Elevation standard deviation inside the hex under (\d+) m\.$/, "Sisihan piawai ketinggian dalam heks di bawah $1 m."],
  [/^Built-up \((\d+)\) is ≥ (\d+%) of the hex's land, whatever else is there\.$/, "Kawasan terbina ($1) ialah ≥ $2 daripada tanah heks, walau apa pun yang lain."],
  [/^(\w+): (\d+) of (\d+) (\w+)(.*)$/, (m, a, x, y, b, rest) => /^(Workforce|Generations|Community)$/.test(a) ? `${tr1(a)}: ${x} daripada ${y} ${tr1(b)}${rest.replace(/(\d+) of (\d+) ([\w-]+(?: \w+)?)/g, (q, i, j, w) => `${i} daripada ${j} ${tr1(w)}`)}` : m],
  [/^Each figure ≈ (.+?) (workers|residents) · (.+) in all(.*)$/, (m, a, w, b, rest) => `Setiap simbol ≈ ${a} ${w === "workers" ? "pekerja" : "penduduk"} · ${b} kesemuanya${rest.replace(" · median age ", " · umur median ")}`],
  [/^One figure per state, (\d{4}); the timeline plays every year\.$/, "Satu angka bagi setiap negeri, $1; garis masa memainkan setiap tahun."],
  [/^June (\d{4}); the timeline plays every year\.$/, "Jun $1; garis masa memainkan setiap tahun."],
  [/^(Income|Poverty|Inequality|Spending|Unemployment) by parliament seat \(P\.001–P\.222\), DOSM (\d{4})\.$/, (m, a, y) => `${tr1(a)} mengikut kerusi Parlimen (P.001–P.222), DOSM ${y}.`],
  [/^(Income|Poverty|Inequality|Spending|Unemployment) by state-assembly seat \(DUN\), DOSM (\d{4})\.$/, (m, a, y) => `${tr1(a)} mengikut kerusi Dewan Undangan Negeri (DUN), DOSM ${y}.`],
  [/(\d) counties\b/g, "$1 daerah"],
  [/#(\d+) of (\d+)/g, "#$1 daripada $2"],
  [/\b(\d[\d.,]*[KMB]?) in all\b/g, "$1 kesemuanya"],
  [/\(1 = highest\)/g, "(1 = tertinggi)"],
  [/\(1 = largest\)/g, "(1 = terbesar)"],
  [/\(1 = fastest growing\)/g, "(1 = paling pesat)"],
  [/\bRM([\d.,]+) (trillion|billion|million)\b/g, (m, n, u) => `RM${n} ${{ trillion: "trilion", billion: "bilion", million: "juta" }[u]}`],
];

// --- phrases (whole words; longest first) -------------------------------------------------------------------------
const PHRASES = {
  // more labels
  "Parliament seats": "Kerusi Parlimen", "State seats (DUN)": "Kerusi DUN",
  "Income (Parliament)": "Pendapatan (Parlimen)", "Poverty (Parliament)": "Kemiskinan (Parlimen)", "Inequality (Parliament)": "Ketaksamaan (Parlimen)",
  "Spending (Parliament)": "Perbelanjaan (Parlimen)", "Unemployment (Parliament)": "Pengangguran (Parlimen)",
  "Income (DUN)": "Pendapatan (DUN)", "Poverty (DUN)": "Kemiskinan (DUN)", "Inequality (DUN)": "Ketaksamaan (DUN)",
  "Spending (DUN)": "Perbelanjaan (DUN)", "Unemployment (DUN)": "Pengangguran (DUN)",
  "Higher is worse": "Lebih tinggi lebih buruk", "Wages": "Gaji", "Doctors": "Doktor", "Death rate": "Kadar kematian", "Treated water": "Air terawat", "Cost of living": "Kos sara hidup",
  "New cars": "Kereta baharu", "Rail flows": "Aliran rel",
  "median monthly wage of employees, RM (constant prices)": "gaji bulanan median pekerja, RM (harga malar)",
  "doctors per 10,000 people": "doktor bagi setiap 10,000 penduduk", "deaths per 1,000 people": "kematian bagi setiap 1,000 penduduk",
  "share of living quarters with treated water": "peratusan tempat kediaman dengan air terawat",
  "RM for a basket of 20 everyday items": "RM bagi sebakul 20 barangan harian",
  "median household income, RM / month": "pendapatan isi rumah median, RM / bulan",
  "mean household spending, RM / month": "purata perbelanjaan isi rumah, RM / bulan",
  "share of households in absolute poverty": "peratusan isi rumah dalam kemiskinan mutlak",
  "Gini coefficient of household income": "pekali Gini pendapatan isi rumah", "share of the labour force": "peratusan tenaga buruh",
  "Timeline": "Garis masa",
  "Malaysia State of Civilisation Observability": "Pemerhatian Ketamadunan Malaysia",
  "Age": "Umur", "DOSM population estimates": "anggaran penduduk DOSM", "Labour Force Survey": "Survei Tenaga Buruh",
  "Commerce": "Perdagangan", "Gov. plaza": "Pusat pentadbiran", "Factories": "Kilang", "Farms": "Ladang",
  "Most specialised cities": "Bandar paling terkhusus", "Most specialised industry": "Industri paling terkhusus", "Most over-represented citizen": "Warga paling ketara",
  "trade, transport, finance, public sector…": "perdagangan, pengangkutan, kewangan, sektor awam…", "chosen industry": "industri pilihan",
  "Enrolment": "Enrolmen", "teachers": "guru", "counties": "daerah", "cities": "bandar", "city": "bandar", "table": "jadual",
  "points · drag to select": "titik · seret untuk memilih", "of the city": "daripada bandar", "mapped sites": "tapak dipetakan",
  "Click one to fly there": "Klik satu untuk terbang ke sana", "park units": "unit taman", "universities": "universiti", "landmarks": "mercu tanda",
  "Above norm": "Melebihi norma", "Age and immigration": "Umur dan imigresen", "Average pay": "Gaji purata", "Base map": "Peta asas",
  "Bachelor's or more": "Ijazah sarjana muda atau lebih", "Born abroad": "Lahir di luar negara", "born abroad": "lahir di luar negara",
  "Born in the state": "Lahir di negeri ini", "Broadband": "Jalur lebar", "Builders & repairers": "Tukang bina & baik pulih",
  "Click a category to show only it": "Klik satu kategori untuk menunjukkannya sahaja", "Colour": "Warna", "DOSM estimates": "Anggaran DOSM",
  "Degree holders": "Pemegang ijazah", "Degrees and income": "Ijazah dan pendapatan", "Degrees": "Ijazah", "Disasters": "Bencana",
  "Drive alone": "Memandu sendirian", "Each chosen by a published rule": "Setiap satu dipilih mengikut peraturan yang diterbitkan",
  "Elders": "Warga emas", "Energy": "Tenaga", "Engineers & scientists": "Jurutera & saintis", "Executives & managers": "Eksekutif & pengurus",
  "Every number traces back to public data: open the": "Setiap angka boleh dijejak kepada data awam: buka",
  "Farmers & foresters": "Petani & pekerja hutan", "Graduate degrees": "Ijazah lanjutan", "Hex map of Malaysia, showing terrain": "Peta heks Malaysia, menunjukkan rupa bumi",
  "selected": "dipilih", "Histogram of district population density": "Histogram kepadatan penduduk daerah", "Histogram of district poverty rates": "Histogram kadar kemiskinan daerah",
  "Home value ÷ income": "Nilai rumah ÷ pendapatan", "Home value": "Nilai rumah", "Households with broadband": "Isi rumah dengan jalur lebar",
  "Hover or drag the scale to show only that range": "Tuding atau seret skala untuk menunjukkan julat itu sahaja", "Its location quotient": "Hasil bahagi letakannya",
  "Kuala Lumpur and its peers": "Kuala Lumpur dan rakan setaranya", "Lower": "Bawah", "Malaysia's mix, same order": "Campuran Malaysia, susunan sama",
  "Mapped power": "Kapasiti kuasa dipetakan", "Metrics": "Metrik", "Nature": "Alam semula jadi", "No rows.": "Tiada baris.", "Park visits": "Lawatan taman",
  "Pinch to zoom, drag to pan (touch)": "Cubit untuk zum, seret untuk gerak (sentuh)", "Public transit": "Pengangkutan awam", "Read with care": "Baca dengan teliti",
  "Rent burden (rent ÷ income)": "Beban sewa (sewa ÷ pendapatan)", "Rent ÷ income": "Sewa ÷ pendapatan", "Selection closed.": "Pilihan ditutup.",
  "Show as": "Tunjuk sebagai", "Sites": "Tapak", "Spread": "Taburan", "The states' make-up": "Komposisi negeri",
  "Tip: drag across the chart below to select a group.": "Petua: seret merentasi carta di bawah untuk memilih kumpulan.",
  "Walk to work": "Berjalan ke tempat kerja", "What counts": "Apa yang dikira", "Who is offline": "Tanpa akses Internet",
  "Who specialises in what": "Pengkhususan setiap bandar", "Who works the land": "Pengusaha tanah", "Work from home": "Bekerja dari rumah",
  "crops + pasture": "tanaman + padang ragut", "developed land": "tanah dibangunkan", "main land use": "guna tanah utama", "of homes subscribe": "isi rumah melanggan",
  "to show or hide them.": "untuk menunjuk atau menyembunyikannya.", "value in": "nilai dalam", "On the map": "Di peta",
  "The cities closest in population. Click one to open it.": "Bandar dengan penduduk paling hampir. Klik satu untuk membukanya.",
  "Kuala Lumpur city on the map": "Bandar Kuala Lumpur di peta", "Type": "Jenis", "Source": "Sumber",
  // top bar, buttons, menus
  "Search towns & states": "Cari bandar & negeri", "Search cities and states": "Cari bandar dan negeri", "Search cities": "Cari bandar",
  "Search places": "Cari tempat", "Search districts": "Cari daerah", "Search results": "Hasil carian", "Search": "Cari",
  "Share this view": "Kongsi paparan ini", "Link to this view": "Pautan ke paparan ini", "Copy link": "Salin pautan",
  "Download image": "Muat turun imej", "Share": "Kongsi", "Almanac pages": "Halaman Almanak", "Open the Almanac": "Buka Almanak",
  "Close the Almanac": "Tutup Almanak", "Almanac": "Almanak", "Help": "Bantuan", "This help": "Bantuan ini", "Close help": "Tutup bantuan",
  "Close panel": "Tutup panel", "Close report": "Tutup laporan", "Close the City View": "Tutup Paparan Bandar",
  "Close the advisors": "Tutup penasihat", "Close lens picker": "Tutup pemilih kanta", "Close": "Tutup",
  "Back to the map": "Kembali ke peta", "Back to terrain": "Kembali ke rupa bumi", "Map layers": "Lapisan peta", "Map lenses": "Kanta peta",
  "Map markers": "Penanda peta", "Map colour": "Warna peta", "Map key": "Petunjuk peta", "Show the map key": "Tunjuk petunjuk peta",
  "Show the minimap": "Tunjuk peta mini", "Minimap: click to jump": "Peta mini: klik untuk melompat", "Minimap": "Peta mini",
  "Show or hide resources on tiles": "Tunjuk atau sembunyi sumber asli pada jubin", "Show or hide resources": "Tunjuk atau sembunyi sumber asli",
  "Resources on tiles": "Sumber asli pada jubin", "Resources": "Sumber asli", "Terrain (no lens)": "Rupa bumi (tanpa kanta)", "Terrain": "Rupa bumi",
  "Turn the lens off (back to terrain)": "Matikan kanta (kembali ke rupa bumi)", "All lenses (L cycles)": "Semua kanta (L untuk tukar)",
  "Choose a lens": "Pilih kanta", "Next / previous lens": "Kanta seterusnya / sebelumnya", "Lens legend": "Petunjuk kanta",
  "Show the full legend": "Tunjuk petunjuk penuh", "Legend": "Petunjuk", "Lenses": "Kanta", "lens": "kanta", "Lens": "Kanta",
  "Colour the map by": "Warnakan peta mengikut", "Related map": "Peta berkaitan", "Map": "Peta", "Roads": "Jalan raya",
  "Railways": "Landasan kereta api", "Palm oil mills": "Kilang sawit", "Wonders": "Keajaiban", "Pan the map": "Gerakkan peta",
  "Zoom in and out": "Zum masuk dan keluar", "Zoom in on a spot": "Zum ke satu titik", "Double-click": "Klik dua kali",
  "Drag": "Seret", "Scroll": "Skrol", "Two fingers": "Dua jari", "Click city": "Klik bandar", "Click land": "Klik tanah",
  "Click or drag to jump": "Klik atau seret untuk melompat", "Press / or Ctrl K to search": "Tekan / atau Ctrl K untuk mencari",
  "Panels": "Panel", "Details": "Butiran", "Open City View": "Buka Paparan Bandar", "View AI world model": "Lihat model dunia AI",
  "Being built with World Labs Atlas": "Sedang dibina dengan World Labs Atlas", "Aerial skyline": "Latar langit dari udara",
  "Drag to turn · W A S D to move · scroll to zoom · double-click to fly there · Esc to close": "Seret untuk berpusing · W A S D untuk bergerak · skrol untuk zum · klik dua kali untuk terbang ke situ · Esc untuk tutup",
  "Loading the world…": "Memuatkan dunia…", "The 3D viewer could not load.": "Pemapar 3D tidak dapat dimuatkan.",
  "The world could not load.": "Dunia ini tidak dapat dimuatkan.",
 "Open the city screen": "Buka skrin bandar",
  "Open that state": "Buka negeri itu", "Advisors": "Penasihat", "All advisors": "Semua penasihat", "Your council": "Majlis anda",
  "Council": "Majlis", "Explore the data": "Teroka data", "Explore": "Teroka", "Your own questions": "Soalan anda sendiri",
  // yields & national
  "National yields": "Hasil negara", "National report": "Laporan negara", "National capital": "Ibu negara", "Yields": "Hasil",
  "Gold (GDP)": "Emas (KDNK)", "Gold": "Emas", "Food workers": "Pekerja makanan", "Food": "Makanan",
  "Production workers": "Pekerja pengeluaran", "Production": "Pengeluaran", "Science workers": "Pekerja sains", "Science jobs": "Pekerjaan sains",
  "Science leaders": "Peneraju sains", "Science": "Sains", "Services workers": "Pekerja perkhidmatan", "Services city": "Bandar perkhidmatan",
  "Services": "Perkhidmatan", "Unemployment rate": "Kadar pengangguran", "Unemployment": "Pengangguran", "Open the report": "Buka laporan",
  "GDP per person": "KDNK per kapita", "GDP / person": "KDNK / kapita", "GDP by sector": "KDNK mengikut sektor", "GDP by industry": "KDNK mengikut industri",
  "Share of Malaysia's GDP": "Bahagian KDNK Malaysia", "Largest GDP": "KDNK terbesar", "Cities by GDP": "Bandar mengikut KDNK", "GDP": "KDNK",
  "RM per resident": "RM setiap penduduk", "per person": "per kapita", "Per person": "Per kapita",
  "ringgit at constant 2015 prices": "ringgit pada harga malar 2015", "of the employed": "daripada penduduk bekerja",
  "of all jobs": "daripada semua pekerjaan", "per 1,000 residents": "bagi setiap 1,000 penduduk",
  // people
  "Population change": "Perubahan penduduk", "Population lens": "Kanta penduduk", "Population": "Penduduk", "population change": "perubahan penduduk",
  "people / km²": "orang / km²", "People per km²": "Orang per km²", "people": "orang", "People": "Rakyat", "Residents": "Penduduk", "residents": "penduduk",
  "employed residents": "penduduk bekerja", "Employed residents": "Penduduk bekerja", "employed": "bekerja", "Employed": "Bekerja",
  "since": "sejak", "Growth by city": "Pertumbuhan bandar", "Growth": "Pertumbuhan", "Fastest-growing cities": "Bandar paling pesat berkembang",
  "Slowest-growing cities": "Bandar paling perlahan berkembang", "Fastest-growing states": "Negeri paling pesat berkembang",
  "Slowest-growing states": "Negeri paling perlahan berkembang", "Fastest growing": "Paling pesat berkembang", "Slowest growing": "Paling perlahan berkembang",
  "Who is growing, who is shrinking": "Kawasan yang berkembang dan yang menyusut", "How crowded": "Tahap kepadatan", "Density": "Kepadatan",
  "Median age": "Umur median", "median age": "umur median", "Largest group": "Etnik utama", "Malay": "Melayu", "Chinese": "Cina",
  "Indian": "India", "Other Bumiputera": "Bumiputera lain", "Other Bumi": "Bumi lain", "Other citizens": "Warganegara lain",
  "Non-citizens": "Bukan warganegara", "non-citizens": "bukan warganegara", "Bumiputera": "Bumiputera", "Birth rate": "Kadar kelahiran",
  "Citizens": "Warga", "Workforce": "Tenaga kerja", "Generations": "Generasi", "Community": "Komuniti", "Children": "Kanak-kanak",
  "Young adults": "Belia", "Middle-aged": "Separuh umur", "60 and over": "60 ke atas", "Under": "Bawah", "by age": "mengikut umur",
  "by ethnic group": "mengikut kumpulan etnik", "by sector (estimated)": "mengikut sektor (anggaran)", "Standout citizens": "Warga menonjol",
  "Each figure": "Setiap simbol", "workers": "pekerja", "Workers by sector": "Pekerja mengikut sektor", "Workers": "Pekerja", "jobs": "pekerjaan",
  "Most workers": "Paling ramai pekerja",
  // prosperity
  "Median household income / mo": "Pendapatan isi rumah median / bln", "Median household income": "Pendapatan isi rumah median",
  "median household income": "pendapatan isi rumah median", "Median income": "Pendapatan median", "Income inequality (Gini)": "Ketaksamaan pendapatan (Gini)",
  "Income inequality": "Ketaksamaan pendapatan", "Income lens": "Kanta pendapatan", "Income": "Pendapatan", "Households in poverty": "Isi rumah miskin",
  "households below the poverty line": "isi rumah di bawah garis kemiskinan", "Poverty lens": "Kanta kemiskinan", "Poverty": "Kemiskinan",
  "Inequality": "Ketaksamaan", "Spending lens": "Kanta perbelanjaan", "Spending table": "Jadual perbelanjaan", "Spending to income": "Nisbah perbelanjaan kepada pendapatan",
  "Spending": "Perbelanjaan", "What households spend": "Perbelanjaan isi rumah", "Most unequal districts": "Daerah paling tidak sama rata",
  "Most equal districts": "Daerah paling sama rata", "Most unequal": "Paling tidak sama rata", "Most equal": "Paling sama rata",
  "per household, monthly": "setiap isi rumah, sebulan", "RM / month": "RM / bulan", "monthly": "bulanan", "Participation": "Penyertaan",
  "Life expectancy": "Jangka hayat", "Piped water": "Air paip", "Electricity": "Elektrik", "Pupils per teacher": "Murid setiap guru",
  "Teachers": "Guru", "Large cities": "Bandar besar",
  // economy sectors
  "Agriculture, forestry & fishing": "Pertanian, perhutanan & perikanan", "Agriculture": "Pertanian", "agriculture": "pertanian",
  "Mining & quarrying (incl. oil & gas)": "Perlombongan & pengkuarian (termasuk minyak & gas)", "Mining & quarrying": "Perlombongan & pengkuarian",
  "Manufacturing and mining": "Pembuatan dan perlombongan", "Manufacturing": "Pembuatan", "manufacturing": "pembuatan", "Mining": "Perlombongan",
  "mining": "perlombongan", "Construction": "Pembinaan", "construction": "pembinaan", "services": "perkhidmatan", "Import duties": "Duti import",
  "Industry": "Industri", "Top industry": "Industri utama", "Specialisation": "Pengkhususan", "Share of jobs": "Bahagian pekerjaan",
  "Malaysia's share": "bahagian Malaysia", "the Malaysian share": "bahagian Malaysia", "Economy": "Ekonomi", "Treasurer": "Bendahari",
  // places & districts
  "Districts · where people work": "Daerah · tempat orang bekerja", "Districts": "Daerah", "District": "Daerah", "districts": "daerah",
  "States": "Negeri", "State": "Negeri", "Cities": "Bandar", "City View": "Paparan Bandar", "City type": "Jenis bandar", "City": "Bandar",
  "Conurbation": "Konurbasi", "Town": "Pekan", "Member districts": "Daerah ahli", "Land area": "Keluasan tanah", "Places": "Tempat", "Place": "Tempat",
  "Commercial hub": "Hab komersial", "Industrial zone": "Zon perindustrian", "Campus": "Kampus", "Government plaza": "Pusat pentadbiran",
  "Plantations & farms": "Ladang & pertanian", "Farm country": "Kawasan pertanian", "Factory town": "Bandar kilang", "Oil town": "Bandar minyak",
  "College town": "Bandar universiti", "Capital city": "Ibu kota", "Public university": "Universiti awam", "Federal administration": "Pentadbiran persekutuan",
  "Strongest speciality": "Pengkhususan terkuat", "rank among cities": "kedudukan antara bandar", "Ranks among": "Kedudukan antara",
  // land & resources
  "Land cover by state": "Litupan tanah mengikut negeri", "Land cover": "Litupan tanah", "What covers the country": "Litupan tanah negara",
  "Tropical forest": "Hutan tropika", "Montane forest": "Hutan pergunungan", "Forest lens": "Kanta hutan", "Forest": "Hutan", "Mangrove": "Paya bakau",
  "Shrubland": "Belukar", "Grassland": "Padang rumput", "Pasture": "Padang ragut", "Cropland": "Kawasan tanaman", "Wetland": "Tanah lembap",
  "Urban": "Bandar", "Barren": "Tanah gersang", "Ice & snow": "Ais & salji", "Open farmland": "Tanah ladang terbuka", "Farmland": "Tanah ladang",
  "Built-up lens": "Kanta kawasan terbina", "Built-up": "Kawasan terbina", "Oil palm lens": "Kanta kelapa sawit", "Oil palm": "Kelapa sawit",
  "Palm estates": "Estet sawit", "Rubber": "Getah", "Oil & gas": "Minyak & gas", "Fruit orchards": "Dusun buah", "Market gardens": "Kebun sayur",
  "Relief": "Relief", "Flat": "Rata", "Hills": "Bukit", "Mountains": "Gunung", "Peaks": "Puncak", "Water": "Air", "Ocean": "Lautan", "Coast": "Pantai",
  "Lake": "Tasik", "Land": "Tanah", "Surveyor General": "Ketua Juruukur", "share of the hex": "bahagian heks", "share of land": "bahagian tanah",
  "of the land": "daripada tanah", "hexes": "heks", "hex": "heks",
  // culture & knowledge
  "Knowledge": "Pengetahuan", "Royal Scholar": "Cendekiawan Diraja", "Culture": "Budaya", "Keeper of Wonders": "Penjaga Keajaiban",
  "Keeper of DOSM": "Penjaga Banci", "Prosperity": "Kemakmuran", "Steward of the Hearth": "Penjaga Kesejahteraan", "Explorer": "Penjelajah",
  "Cartographer": "Kartografer", "Landmarks": "Mercu tanda", "landmark": "mercu tanda", "National parks": "Taman negara",
  "Research universities": "Universiti penyelidikan", "Universities": "Universiti", "Daily life": "Kehidupan harian",
  // tables & charts
  "Sort by": "Isih mengikut", "Table": "Jadual", "Chart": "Carta", "Grid": "Grid", "Name": "Nama", "Value": "Nilai", "Count": "Bilangan",
  "Filter": "Tapis", "Columns": "Lajur", "Ratio": "Nisbah", "Rank by": "Susun mengikut", "Ranking": "Kedudukan", "Ranks": "Kedudukan",
  "Leaderboards": "Carta kedudukan", "Highest": "Tertinggi", "Lowest": "Terendah", "Largest": "Terbesar", "Median": "Median",
  "Compare": "Banding", "Comparison": "Perbandingan", "Size": "Saiz", "Level": "Peringkat", "Areas": "Kawasan", "None": "Tiada", "Other": "Lain-lain",
  "No data": "Tiada data", "Sources": "Sumber data", "homepage": "laman utama", "Scale": "Skala", "higher is better": "lebih tinggi lebih baik",
  "higher is worse": "lebih tinggi lebih buruk", "Higher is better": "Lebih tinggi lebih baik", "years at birth": "tahun semasa lahir", "years": "tahun",
  "Yields · rank among states": "Hasil · kedudukan antara negeri", "Leading cities": "Bandar terkemuka", "Biggest cities": "Bandar terbesar",
};

// --- engine ---------------------------------------------------------------------------------------------------------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const entries = Object.entries(PHRASES).sort((a, b) => b[0].length - a[0].length);
const PHRASE_RE = new RegExp(`(?<![A-Za-z])(?:${entries.map(([k]) => esc(k)).join("|")})(?![A-Za-z])`, "g");
const SKIP = /Sdn\.? Bhd|Berhad|\bBhd\b|Universiti |https?:|\.json|\.csv|data\.gov\.my|DOSM data-open/;
const cache = new Map();

function tr1(s) { return PHRASES[s] ?? s; }

function phraseTr(s, long) {
  const before = s;
  for (const [re, rep] of RULES) s = s.replace(re, rep);
  if (long && s === before) return s; // a long sentence no rule knows stays whole in English (no half-translations)
  const out = s.replace(PHRASE_RE, (m) => PHRASES[m] ?? m);
  // Phrase-by-phrase output that still reads as an English sentence is worse than English: keep the original.
  if (out !== before && ENGLISH.test(out)) return before;
  return out;
}
const ENGLISH = /(?<![A-Za-z'’])(the|and|where|what|how|is|are|of|to|in|with|it|its|they|their|for|by|who|from|that|this|on|at|or|not|each|any|than|was|be|can|one)(?![A-Za-z'’])/;

const SHORT = 70;
const SPLIT = /(?<!\b(?:incl|Gov|al|e\.g|i\.e|vs|W\.P|U\.S|no)\.)(?<=[.!?])(\s+)/;

function seg1(seg) {
  const k = seg.trim();
  if (SENTENCES[k]) return seg.replace(k, SENTENCES[k]);
  // "Label: sentence" (yield and column tooltips): translate the label and the sentence separately
  const m = /^(.{2,40}?): (.+)$/.exec(k);
  if (m && (PHRASES[m[1]] || SENTENCES[m[1]]) && SENTENCES[m[2]]) return seg.replace(k, `${PHRASES[m[1]] || SENTENCES[m[1]]}: ${SENTENCES[m[2]]}`);
  return phraseTr(seg, k.length > SHORT);
}

export function t(text) {
  if (LANG !== "ms" || !text || typeof text !== "string" || !/[A-Za-z]{2}/.test(text)) return text;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  let out;
  const trimmed = text.trim();
  if (SENTENCES[trimmed]) out = text.replace(trimmed, SENTENCES[trimmed]);
  else if (SKIP.test(text)) out = text;
  else {
    // Sentence by sentence. A text whose sentences come out partly Malay and partly English stays all English.
    const parts = text.split(SPLIT);
    let changed = false, leftover = false;
    const res = parts.map((seg) => {
      if (/^\s*$/.test(seg)) return seg;
      const r = seg1(seg);
      if (r !== seg) changed = true;
      else if (ENGLISH.test(seg)) leftover = true;
      return r;
    });
    out = changed && leftover && parts.length > 1 ? text : res.join("");
  }
  if (cache.size > 20000) cache.clear();
  cache.set(text, out);
  return out;
}

// Canvas: map labels in upper case ("FARM COUNTRY") are looked up in title case and returned in upper case.
function tCanvas(s) {
  if (typeof s !== "string" || !/[A-Za-z]{2}/.test(s)) return s;
  if (s === s.toUpperCase() && /[A-Z]{3}/.test(s)) {
    const title = s.charAt(0) + s.slice(1).toLowerCase();
    const r = t(title);
    return r !== title ? r.toUpperCase() : s;
  }
  return t(s);
}

if (LANG === "ms") {
  const P = CanvasRenderingContext2D.prototype;
  for (const fn of ["fillText", "strokeText", "measureText"]) {
    const orig = P[fn];
    P[fn] = function (text, ...rest) { return orig.call(this, tCanvas(text), ...rest); };
  }
  if (typeof OffscreenCanvasRenderingContext2D !== "undefined") {
    const O = OffscreenCanvasRenderingContext2D.prototype;
    for (const fn of ["fillText", "strokeText", "measureText"]) {
      const orig = O[fn];
      O[fn] = function (text, ...rest) { return orig.call(this, tCanvas(text), ...rest); };
    }
  }

  const ATTRS = ["title", "aria-label", "placeholder", "alt"];
  const done = new WeakMap(); // text node → the value we last wrote
  const fixText = (n) => {
    const v = n.nodeValue;
    if (done.get(n) === v) return;
    const r = t(v);
    done.set(n, r);
    if (r !== v) n.nodeValue = r;
  };
  const fixEl = (el) => {
    if (el.nodeType !== 1 || el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v) { const r = t(v); if (r !== v) el.setAttribute(a, r); }
    }
  };
  const walk = (root) => {
    if (root.nodeType === 3) return fixText(root);
    if (root.nodeType !== 1) return;
    fixEl(root);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = it.nextNode(); n; n = it.nextNode()) {
      if (n.nodeType === 3) {
        const p = n.parentNode;
        if (p && (p.tagName === "SCRIPT" || p.tagName === "STYLE")) continue;
        fixText(n);
      } else fixEl(n);
    }
  };
  const start = () => {
    walk(document.body);
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "characterData") fixText(m.target);
        else if (m.type === "attributes") fixEl(m.target);
        else for (const n of m.addedNodes) walk(n);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    document.title = "Pemerhatian Ketamadunan Malaysia";
  };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
}

// The BM | EN switch in the top bar.
function mountSwitch() {
  const bar = document.querySelector("#topbar .tb-buttons");
  if (!bar || document.getElementById("lang-switch")) return;
  const wrap = document.createElement("div");
  wrap.id = "lang-switch";
  wrap.className = "lang-switch";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", LANG === "ms" ? "Bahasa" : "Language");
  for (const [code, label, name] of [["ms", "BM", "Bahasa Malaysia"], ["en", "EN", "English"]]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn lang-btn" + (LANG === code ? " on" : "");
    b.textContent = label;
    b.setAttribute("aria-pressed", String(LANG === code));
    b.setAttribute("data-lang", code);
    b.title = name;
    b.onclick = () => { if (LANG !== code) setLang(code); };
    wrap.appendChild(b);
  }
  bar.prepend(wrap);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountSwitch);
else mountSwitch();
