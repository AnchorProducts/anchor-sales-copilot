// City search for OEM Partner Contacts. The partner lists are filed by state,
// with no cities in them, so a city typed in the search is turned into its
// state here: "Dallas" finds the Texas territories. Big cities, metro suburbs
// reps quote, and every capital; a city not listed still finds nothing, and
// the state picker covers the rest. Same file as the website's
// src/lib/portal/oemCities.ts — keep them in step.

import { REGION_NAMES } from "./shared";

const CITIES: Record<string, string> = {
  AL: "Birmingham,Montgomery,Huntsville,Mobile,Tuscaloosa,Hoover,Dothan,Auburn,Decatur,Madison,Florence,Gadsden,Vestavia Hills,Phenix City,Prattville,Opelika",
  AK: "Anchorage,Fairbanks,Juneau,Wasilla,Sitka,Ketchikan,Kenai,Kodiak,Palmer",
  AZ: "Phoenix,Tucson,Mesa,Chandler,Scottsdale,Glendale,Gilbert,Tempe,Peoria,Surprise,Yuma,Avondale,Goodyear,Flagstaff,Buckeye,Casa Grande,Lake Havasu City,Maricopa,Prescott,Sierra Vista,Queen Creek",
  AR: "Little Rock,Fort Smith,Fayetteville,Springdale,Jonesboro,North Little Rock,Conway,Rogers,Bentonville,Pine Bluff,Hot Springs,Benton,Texarkana,Russellville",
  CA: "Los Angeles,San Diego,San Jose,San Francisco,Fresno,Sacramento,Long Beach,Oakland,Bakersfield,Anaheim,Santa Ana,Riverside,Stockton,Irvine,Chula Vista,Fremont,San Bernardino,Modesto,Fontana,Moreno Valley,Santa Clarita,Glendale,Huntington Beach,Oxnard,Ontario,Rancho Cucamonga,Oceanside,Garden Grove,Elk Grove,Corona,Lancaster,Palmdale,Salinas,Hayward,Pomona,Sunnyvale,Escondido,Torrance,Pasadena,Orange,Fullerton,Roseville,Visalia,Thousand Oaks,Concord,Santa Rosa,Simi Valley,Victorville,Vallejo,Berkeley,El Monte,Downey,Costa Mesa,Inglewood,Carlsbad,San Mateo,Ventura,Temecula,Santa Clara,Palo Alto,Burbank,Murrieta,Redding,Chico,Santa Barbara,Palm Springs,San Luis Obispo,Santa Monica,Walnut Creek,Livermore,Pleasanton,Redwood City,Mountain View,Newport Beach,Irvine,Merced,Napa,Davis,Yuba City,Eureka",
  CO: "Denver,Colorado Springs,Aurora,Fort Collins,Lakewood,Thornton,Arvada,Westminster,Pueblo,Greeley,Boulder,Longmont,Loveland,Broomfield,Castle Rock,Centennial,Grand Junction,Littleton,Parker,Englewood,Durango,Golden",
  CT: "Bridgeport,New Haven,Stamford,Hartford,Waterbury,Norwalk,Danbury,New Britain,Bristol,Meriden,West Hartford,Greenwich,Milford,Middletown,Shelton,Norwich,New London",
  DE: "Wilmington,Dover,Newark,Middletown,Smyrna,Milford,Seaford,Georgetown,Rehoboth Beach,Lewes",
  DC: "Washington",
  FL: "Jacksonville,Miami,Tampa,Orlando,St. Petersburg,Saint Petersburg,Hialeah,Port St. Lucie,Tallahassee,Cape Coral,Fort Lauderdale,Pembroke Pines,Hollywood,Gainesville,Miramar,Coral Springs,Lakeland,Clearwater,Palm Bay,West Palm Beach,Pompano Beach,Miami Gardens,Davie,Boca Raton,Sunrise,Plantation,Deltona,Palm Coast,Fort Myers,Deerfield Beach,Melbourne,Boynton Beach,Daytona Beach,Kissimmee,Ocala,Naples,Sarasota,Bradenton,Pensacola,Panama City,Port Charlotte,Delray Beach,Jupiter,Doral,Homestead,Key West,Destin,Fort Walton Beach,Sanford,St. Augustine,Winter Haven,Brandon,Largo,Sebring,Vero Beach",
  GA: "Atlanta,Columbus,Augusta,Macon,Savannah,Athens,Sandy Springs,South Fulton,Roswell,Johns Creek,Warner Robins,Albany,Alpharetta,Marietta,Valdosta,Smyrna,Dunwoody,Brookhaven,Peachtree City,Newnan,Gainesville,Kennesaw,Lawrenceville,Duluth,Norcross,Rome,Dalton,Statesboro,Brunswick,Stockbridge,McDonough",
  HI: "Honolulu,Hilo,Kailua,Kapolei,Pearl City,Waipahu,Kahului,Kihei,Lahaina,Kaneohe,Lihue,Kona,Kailua-Kona",
  ID: "Boise,Meridian,Nampa,Idaho Falls,Caldwell,Pocatello,Coeur d'Alene,Twin Falls,Post Falls,Lewiston,Rexburg,Eagle,Moscow,Sandpoint",
  IL: "Chicago,Aurora,Joliet,Naperville,Rockford,Springfield,Elgin,Peoria,Champaign,Waukegan,Cicero,Bloomington,Arlington Heights,Evanston,Schaumburg,Bolingbrook,Palatine,Skokie,Des Plaines,Orland Park,Tinley Park,Oak Lawn,Berwyn,Mount Prospect,Normal,Wheaton,Downers Grove,Hoffman Estates,Oak Park,Elmhurst,Decatur,Urbana,Carbondale,Quincy,Moline,Rock Island,Danville,Kankakee,DeKalb,O'Fallon,Belleville,Edwardsville,Lombard,Oak Brook,Itasca,Rosemont,Elk Grove Village,Northbrook",
  IN: "Indianapolis,Fort Wayne,Evansville,South Bend,Carmel,Fishers,Bloomington,Hammond,Gary,Lafayette,Muncie,Terre Haute,Kokomo,Noblesville,Anderson,Greenwood,Elkhart,Mishawaka,Lawrence,Jeffersonville,Columbus,West Lafayette,Westfield,Merrillville,Valparaiso,Richmond,New Albany,Zionsville",
  IA: "Des Moines,Cedar Rapids,Davenport,Sioux City,Iowa City,Ankeny,West Des Moines,Ames,Waterloo,Council Bluffs,Dubuque,Urbandale,Cedar Falls,Marion,Bettendorf,Mason City,Clive,Ottumwa,Fort Dodge,Burlington",
  KS: "Wichita,Overland Park,Kansas City,Olathe,Topeka,Lawrence,Shawnee,Lenexa,Manhattan,Salina,Hutchinson,Leavenworth,Leawood,Dodge City,Garden City,Emporia,Junction City,Pittsburg,Hays,Liberal",
  KY: "Louisville,Lexington,Bowling Green,Owensboro,Covington,Georgetown,Richmond,Florence,Hopkinsville,Nicholasville,Elizabethtown,Henderson,Frankfort,Paducah,Independence,Jeffersontown,Ashland,Murray,Somerset,Danville",
  LA: "New Orleans,Baton Rouge,Shreveport,Lafayette,Lake Charles,Kenner,Bossier City,Monroe,Alexandria,Houma,Metairie,Slidell,Hammond,Covington,Mandeville,Ruston,Natchitoches,Thibodaux,New Iberia,Gonzales",
  ME: "Portland,Lewiston,Bangor,South Portland,Auburn,Biddeford,Sanford,Saco,Augusta,Westbrook,Waterville,Brunswick,Scarborough,Presque Isle,Bar Harbor",
  MD: "Baltimore,Columbia,Germantown,Silver Spring,Waldorf,Frederick,Ellicott City,Glen Burnie,Gaithersburg,Rockville,Bethesda,Dundalk,Bowie,Towson,Hagerstown,Annapolis,Salisbury,College Park,Laurel,Ocean City,Cumberland,Owings Mills,Hanover,Odenton,Largo,Landover,Upper Marlboro,Easton",
  MA: "Boston,Worcester,Springfield,Cambridge,Lowell,Brockton,Quincy,Lynn,New Bedford,Fall River,Newton,Lawrence,Somerville,Framingham,Haverhill,Waltham,Malden,Brookline,Plymouth,Medford,Taunton,Chicopee,Weymouth,Revere,Peabody,Methuen,Barnstable,Pittsfield,Attleboro,Woburn,Burlington,Marlborough,Hyannis,Salem,Beverly,Leominster,Fitchburg,Northampton,Amherst,Andover,Billerica,Braintree,Natick,Needham,Norwood,Westfield",
  MI: "Detroit,Grand Rapids,Warren,Sterling Heights,Ann Arbor,Lansing,Dearborn,Clinton Township,Canton,Livonia,Troy,Westland,Farmington Hills,Flint,Wyoming,Southfield,Rochester Hills,Kalamazoo,Novi,Taylor,Pontiac,St. Clair Shores,Royal Oak,Battle Creek,Saginaw,Kentwood,East Lansing,Portage,Midland,Muskegon,Bay City,Jackson,Holland,Traverse City,Marquette,Auburn Hills,Okemos,Monroe,Port Huron,Mount Pleasant,Birmingham,Wixom",
  MN: "Minneapolis,St. Paul,Saint Paul,Rochester,Duluth,Bloomington,Brooklyn Park,Plymouth,Woodbury,Maple Grove,St. Cloud,Saint Cloud,Lakeville,Blaine,Eagan,Burnsville,Eden Prairie,Coon Rapids,Apple Valley,Edina,Minnetonka,Mankato,Moorhead,Shakopee,Maplewood,Roseville,Winona,Owatonna,Brainerd,Bemidji,Hibbing,Willmar,Eagan",
  MS: "Jackson,Gulfport,Southaven,Biloxi,Hattiesburg,Olive Branch,Tupelo,Meridian,Madison,Clinton,Pearl,Horn Lake,Oxford,Brandon,Starkville,Columbus,Ridgeland,Vicksburg,Pascagoula,Greenville,Natchez",
  MO: "Kansas City,St. Louis,Saint Louis,Springfield,Columbia,Independence,Lee's Summit,O'Fallon,St. Joseph,St. Charles,St. Peters,Blue Springs,Joplin,Chesterfield,Jefferson City,Cape Girardeau,Florissant,Wentzville,Liberty,Ballwin,Raytown,Kirkwood,Maryland Heights,Hazelwood,Rolla,Sedalia,Branson,Poplar Bluff,Fenton,Earth City",
  MT: "Billings,Missoula,Great Falls,Bozeman,Butte,Helena,Kalispell,Havre,Anaconda,Miles City,Whitefish,Belgrade,Livingston,Sidney",
  NE: "Omaha,Lincoln,Bellevue,Grand Island,Kearney,Fremont,Hastings,Norfolk,Columbus,North Platte,Papillion,La Vista,Scottsbluff,South Sioux City,Beatrice",
  NV: "Las Vegas,Henderson,Reno,North Las Vegas,Sparks,Carson City,Fernley,Elko,Mesquite,Boulder City,Fallon,Winnemucca,Pahrump,Summerlin",
  NH: "Manchester,Nashua,Concord,Derry,Dover,Rochester,Salem,Merrimack,Hudson,Londonderry,Keene,Bedford,Portsmouth,Goffstown,Laconia,Hampton,Lebanon,Claremont",
  NJ: "Newark,Jersey City,Paterson,Elizabeth,Lakewood,Edison,Woodbridge,Toms River,Hamilton,Trenton,Clifton,Camden,Brick,Cherry Hill,Passaic,Union City,Middletown,Old Bridge,Bayonne,East Orange,North Bergen,Vineland,Hoboken,Piscataway,New Brunswick,Princeton,Morristown,Hackensack,Parsippany,Atlantic City,Freehold,Wayne,Mahwah,Paramus,Secaucus,Somerset,Bridgewater,Mount Laurel,Moorestown,Pennsauken,Kearny,Linden,Rahway,Perth Amboy,Sayreville,Fort Lee,Livingston,Montclair,Red Bank,Asbury Park,Flemington,Ocean City",
  NM: "Albuquerque,Las Cruces,Rio Rancho,Santa Fe,Roswell,Farmington,Hobbs,Clovis,Carlsbad,Alamogordo,Gallup,Los Alamos,Deming,Las Vegas,Taos,Artesia,Los Lunas",
  NY: "New York,New York City,NYC,Manhattan,Brooklyn,Queens,Bronx,Staten Island,Buffalo,Rochester,Yonkers,Syracuse,Albany,New Rochelle,Mount Vernon,Schenectady,Utica,White Plains,Hempstead,Troy,Niagara Falls,Binghamton,Freeport,Valley Stream,Long Beach,Ithaca,Poughkeepsie,Rome,Saratoga Springs,Watertown,Elmira,Jamestown,Newburgh,Middletown,Kingston,Plattsburgh,Hicksville,Garden City,Long Island City,Ronkonkoma,Hauppauge,Melville,Islandia,Huntington,Babylon,Islip,Riverhead,Southampton,Glens Falls,Oswego,Auburn,Batavia,Cheektowaga,Amherst,Tonawanda,Lockport,Olean,Cortland,Oneonta,Peekskill,Tarrytown,Nyack,Spring Valley",
  NC: "Charlotte,Raleigh,Greensboro,Durham,Winston-Salem,Fayetteville,Cary,Wilmington,High Point,Concord,Asheville,Greenville,Gastonia,Jacksonville,Apex,Huntersville,Chapel Hill,Burlington,Rocky Mount,Kannapolis,Mooresville,Wake Forest,Wilson,Holly Springs,Hickory,Indian Trail,Matthews,Mint Hill,Cornelius,Goldsboro,Salisbury,Monroe,Morrisville,Garner,New Bern,Sanford,Statesville,Boone,Kinston,Lumberton,Hendersonville,Morganton,Elizabeth City",
  ND: "Fargo,Bismarck,Grand Forks,Minot,West Fargo,Williston,Dickinson,Mandan,Jamestown,Wahpeton,Devils Lake,Valley City",
  OH: "Columbus,Cleveland,Cincinnati,Toledo,Akron,Dayton,Parma,Canton,Youngstown,Lorain,Hamilton,Springfield,Kettering,Elyria,Lakewood,Cuyahoga Falls,Middletown,Euclid,Newark,Mansfield,Mentor,Beavercreek,Cleveland Heights,Strongsville,Dublin,Fairfield,Findlay,Warren,Lancaster,Lima,Huber Heights,Westerville,Marion,Grove City,Delaware,Mason,Hilliard,Westlake,Solon,North Olmsted,Brunswick,Medina,Sandusky,Zanesville,Athens,Chillicothe,Wooster,Ashland,Massillon,Bowling Green,Kent,Oxford,West Chester,Twinsburg,Hudson,Sharonville,Blue Ash",
  OK: "Oklahoma City,Tulsa,Norman,Broken Arrow,Edmond,Lawton,Moore,Midwest City,Enid,Stillwater,Owasso,Muskogee,Bartlesville,Shawnee,Yukon,Bixby,Ardmore,Ponca City,Duncan,Del City,Jenks,Sand Springs,Sapulpa,Mustang,Claremore,McAlester,Durant,Tahlequah,Chickasha,Altus,Guymon,Woodward",
  OR: "Portland,Salem,Eugene,Gresham,Hillsboro,Beaverton,Bend,Medford,Springfield,Corvallis,Albany,Tigard,Lake Oswego,Keizer,Grants Pass,Oregon City,McMinnville,Redmond,Tualatin,West Linn,Wilsonville,Klamath Falls,Ashland,Roseburg,Coos Bay,Pendleton,Hermiston,The Dalles,Astoria,Newberg,Happy Valley,Clackamas,Milwaukie",
  PA: "Philadelphia,Pittsburgh,Allentown,Erie,Reading,Scranton,Bethlehem,Lancaster,Harrisburg,Altoona,York,State College,Wilkes-Barre,Chester,Norristown,Easton,Lebanon,Hazleton,Williamsport,Johnstown,King of Prussia,Levittown,Bensalem,Upper Darby,Abington,Hershey,Mechanicsburg,Camp Hill,Carlisle,Chambersburg,Gettysburg,Hanover,Pottstown,Pottsville,West Chester,Exton,Malvern,Wayne,Conshohocken,Plymouth Meeting,Blue Bell,Horsham,Warminster,Doylestown,Media,Stroudsburg,Butler,Greensburg,Washington,Cranberry Township,Monroeville,Bethel Park,McKeesport,New Castle,Sharon,Meadville,Oil City,DuBois,Indiana,Lewistown,Sunbury,Bloomsburg,Lock Haven,Wilkes Barre,Kingston,Pittston,Allentown,Whitehall,Nazareth",
  RI: "Providence,Warwick,Cranston,Pawtucket,East Providence,Woonsocket,Cumberland,Coventry,North Providence,South Kingstown,West Warwick,Johnston,North Kingstown,Newport,Bristol,Westerly,Smithfield,Lincoln",
  SC: "Charleston,Columbia,North Charleston,Mount Pleasant,Rock Hill,Greenville,Summerville,Goose Creek,Sumter,Hilton Head Island,Florence,Spartanburg,Myrtle Beach,Greer,Aiken,Anderson,Mauldin,Conway,Simpsonville,Easley,Lexington,Hanahan,North Augusta,Beaufort,Bluffton,Clemson,Orangeburg,Fort Mill,Indian Land,Seneca",
  SD: "Sioux Falls,Rapid City,Aberdeen,Brookings,Watertown,Mitchell,Yankton,Pierre,Huron,Spearfish,Vermillion,Box Elder,Sturgis",
  TN: "Nashville,Memphis,Knoxville,Chattanooga,Clarksville,Murfreesboro,Franklin,Jackson,Johnson City,Bartlett,Hendersonville,Kingsport,Collierville,Smyrna,Cleveland,Brentwood,Germantown,Columbia,Spring Hill,La Vergne,Gallatin,Cookeville,Mount Juliet,Lebanon,Morristown,Oak Ridge,Maryville,Bristol,Farragut,Shelbyville,Tullahoma,Dickson,Sevierville,Pigeon Forge,Gatlinburg,Athens,Dyersburg,Martin,Union City,Crossville,Goodlettsville,Antioch,Millington",
  TX: "Houston,San Antonio,Dallas,Austin,Fort Worth,El Paso,Arlington,Corpus Christi,Plano,Laredo,Lubbock,Irving,Garland,Frisco,McKinney,Amarillo,Grand Prairie,Brownsville,Killeen,Pasadena,Mesquite,McAllen,Denton,Waco,Carrollton,Midland,Abilene,Round Rock,Odessa,Pearland,College Station,Lewisville,Richardson,League City,Tyler,Beaumont,Allen,Sugar Land,Wichita Falls,Edinburg,Conroe,San Angelo,Bryan,New Braunfels,Mission,Longview,Pharr,Baytown,Flower Mound,Temple,Missouri City,Cedar Park,Georgetown,North Richland Hills,Harlingen,Victoria,Mansfield,Rowlett,Pflugerville,San Marcos,Euless,DeSoto,Grapevine,Bedford,Galveston,Port Arthur,Texas City,Katy,Spring,The Woodlands,Cypress,Humble,Kingwood,Tomball,Stafford,Friendswood,Rosenberg,Richmond,Deer Park,La Porte,Seabrook,Webster,Channelview,Coppell,Addison,Farmers Branch,Keller,Southlake,Colleyville,Hurst,Haltom City,Duncanville,Cedar Hill,Lancaster,Rockwall,Wylie,Sherman,Denison,Weatherford,Cleburne,Burleson,Waxahachie,Corsicana,Ennis,Kyle,Buda,Leander,Hutto,Lakeway,Bastrop,Seguin,Schertz,Converse,Boerne,Kerrville,Del Rio,Eagle Pass,Nacogdoches,Lufkin,Huntsville,Texarkana,Paris,Marshall,Big Spring,Alvin,Angleton,Lake Jackson,Freeport,Bay City,Port Lavaca,Kingsville,Alice,Weslaco,San Benito,Uvalde,Stephenville,Brownwood,Granbury,Mineral Wells,Gainesville,Greenville,Mount Pleasant,Athens,Palestine,Jacksonville,Orange,Nederland,Port Neches,Vidor,Brenham,Navasota,Belton,Copperas Cove,Harker Heights,Fort Hood,Sachse,The Colony,Little Elm,Prosper,Celina,Anna,Forney,Royse City,Midlothian,Red Oak,Saginaw,Haslet,Northlake,Roanoke,Trophy Club",
  UT: "Salt Lake City,West Valley City,West Jordan,Provo,Orem,Sandy,St. George,Saint George,Ogden,Layton,South Jordan,Lehi,Millcreek,Taylorsville,Logan,Murray,Draper,Bountiful,Riverton,Herriman,Spanish Fork,Roy,Pleasant Grove,Kearns,Tooele,Cedar City,Springville,American Fork,Kaysville,Clearfield,Syracuse,Park City,Heber City,Vernal,Price,Moab,Midvale,Cottonwood Heights,Holladay,Eagle Mountain,Saratoga Springs",
  VT: "Burlington,South Burlington,Rutland,Essex Junction,Barre,Montpelier,Winooski,St. Albans,Newport,Vergennes,Brattleboro,Bennington,Middlebury,St. Johnsbury,Colchester,Williston,Springfield,Hartford,White River Junction",
  VA: "Virginia Beach,Chesapeake,Norfolk,Arlington,Richmond,Newport News,Alexandria,Hampton,Roanoke,Portsmouth,Suffolk,Lynchburg,Harrisonburg,Leesburg,Charlottesville,Blacksburg,Danville,Manassas,Petersburg,Fredericksburg,Winchester,Salem,Herndon,Staunton,Fairfax,Hopewell,Christiansburg,Waynesboro,Colonial Heights,Radford,Bristol,Reston,McLean,Tysons,Vienna,Falls Church,Sterling,Ashburn,Chantilly,Centreville,Springfield,Woodbridge,Dale City,Lorton,Glen Allen,Midlothian,Chester,Mechanicsville,Williamsburg,Yorktown,Smithfield,Front Royal,Culpeper,Warrenton,Martinsville,Abingdon,Wytheville,Galax",
  WA: "Seattle,Spokane,Tacoma,Vancouver,Bellevue,Kent,Everett,Renton,Spokane Valley,Federal Way,Yakima,Kirkland,Bellingham,Auburn,Kennewick,Pasco,Marysville,Redmond,Sammamish,Lakewood,Richland,Shoreline,Olympia,Lacey,Burien,Bothell,Edmonds,Puyallup,Bremerton,Lynnwood,Issaquah,Wenatchee,Mount Vernon,Walla Walla,Pullman,Longview,Lake Stevens,Tukwila,SeaTac,Woodinville,Mukilteo,Port Angeles,Moses Lake,Ellensburg,Anacortes,Oak Harbor,Camas,Battle Ground,Gig Harbor,Tumwater,Aberdeen,Centralia,Sunnyside",
  WV: "Charleston,Huntington,Morgantown,Parkersburg,Wheeling,Weirton,Fairmont,Martinsburg,Beckley,Clarksburg,South Charleston,St. Albans,Vienna,Bluefield,Moundsville,Bridgeport,Oak Hill,Dunbar,Elkins,Hurricane,Princeton,Teays Valley,Lewisburg,Shepherdstown,Charles Town",
  WI: "Milwaukee,Madison,Green Bay,Kenosha,Racine,Appleton,Waukesha,Eau Claire,Oshkosh,Janesville,West Allis,La Crosse,Sheboygan,Wauwatosa,Fond du Lac,New Berlin,Wausau,Brookfield,Greenfield,Beloit,Franklin,Oak Creek,Manitowoc,West Bend,Sun Prairie,Superior,Stevens Point,Neenah,Fitchburg,Muskego,Mequon,Menomonee Falls,De Pere,Middleton,Watertown,Marshfield,Pewaukee,Germantown,Kaukauna,Menasha,Wisconsin Rapids,Chippewa Falls,Rhinelander,Hudson,River Falls,Platteville,Whitewater,Baraboo,Wisconsin Dells",
  WY: "Cheyenne,Casper,Laramie,Gillette,Rock Springs,Sheridan,Green River,Evanston,Riverton,Jackson,Cody,Rawlins,Lander,Torrington,Powell,Douglas",
  PR: "San Juan,Bayamón,Bayamon,Carolina,Ponce,Caguas,Guaynabo,Arecibo,Toa Baja,Mayagüez,Mayaguez,Trujillo Alto,Fajardo,Humacao,Dorado,Aguadilla,Cayey,Vega Baja,Manatí,Manati,Juncos,Gurabo,Río Grande,Rio Grande",
  VI: "Charlotte Amalie,St. Thomas,Saint Thomas,St. Croix,Saint Croix,Christiansted,Frederiksted,St. John,Saint John,Cruz Bay",
  AB: "Calgary,Edmonton,Red Deer,Lethbridge,St. Albert,Medicine Hat,Grande Prairie,Airdrie,Spruce Grove,Leduc,Fort McMurray,Okotoks,Cochrane,Lloydminster,Camrose,Brooks,Cold Lake,Canmore,Banff,Sherwood Park",
  BC: "Vancouver,Surrey,Burnaby,Richmond,Abbotsford,Coquitlam,Kelowna,Saanich,Langley,Delta,Kamloops,Nanaimo,Victoria,Chilliwack,Maple Ridge,Prince George,New Westminster,Port Coquitlam,North Vancouver,West Vancouver,Vernon,Penticton,Campbell River,Mission,Courtenay,Port Moody,Squamish,Whistler,Cranbrook,Fort St. John,Terrace,Prince Rupert,White Rock,Duncan,Parksville,Salmon Arm,Nelson,Trail,Williams Lake,Quesnel,Dawson Creek",
  NB: "Moncton,Saint John,Fredericton,Dieppe,Riverview,Miramichi,Edmundston,Bathurst,Campbellton,Quispamsis,Rothesay,Oromocto,Sackville,Shediac,Woodstock,Sussex,Caraquet",
  NS: "Halifax,Dartmouth,Sydney,Truro,New Glasgow,Glace Bay,Kentville,Amherst,Bridgewater,Yarmouth,Antigonish,Wolfville,Bedford,Lower Sackville,Cole Harbour,Port Hawkesbury,Lunenburg,Digby",
  ON: "Toronto,Ottawa,Mississauga,Brampton,Hamilton,London,Markham,Vaughan,Kitchener,Windsor,Richmond Hill,Oakville,Burlington,Oshawa,Greater Sudbury,Sudbury,Barrie,St. Catharines,Guelph,Cambridge,Whitby,Kingston,Ajax,Milton,Thunder Bay,Waterloo,Chatham,Brantford,Pickering,Niagara Falls,Newmarket,Peterborough,Sarnia,Sault Ste. Marie,Caledon,Belleville,North Bay,Welland,Cornwall,Aurora,Halton Hills,Georgina,Clarington,Timmins,Orillia,Stratford,Orangeville,Woodstock,St. Thomas,Collingwood,Etobicoke,Scarborough,North York,Kanata,Nepean,Bolton,Concord,Stouffville,Innisfil,Owen Sound,Leamington,Brockville,Pembroke,Cobourg,Kenora,Midland,Tillsonburg,Simcoe",
  PE: "Charlottetown,Summerside,Stratford,Cornwall,Montague,Kensington,Souris,Alberton,Tignish",
  QC: "Montreal,Montréal,Quebec City,Québec,Quebec,Laval,Gatineau,Longueuil,Sherbrooke,Saguenay,Lévis,Levis,Trois-Rivières,Trois-Rivieres,Terrebonne,Saint-Jean-sur-Richelieu,Repentigny,Brossard,Drummondville,Saint-Jérôme,Saint-Jerome,Granby,Blainville,Saint-Hyacinthe,Shawinigan,Dollard-des-Ormeaux,Rimouski,Châteauguay,Chateauguay,Mascouche,Victoriaville,Rouyn-Noranda,Mirabel,Boucherville,Joliette,Vaudreuil-Dorion,Salaberry-de-Valleyfield,Sept-Îles,Sept-Iles,Val-d'Or,Alma,Baie-Comeau,Thetford Mines,Pointe-Claire,Dorval,Saint-Laurent,Kirkland,Beaconsfield,Boisbriand,Sainte-Julie,Chambly,Magog,Saint-Eustache",
  SK: "Saskatoon,Regina,Prince Albert,Moose Jaw,Swift Current,Yorkton,North Battleford,Estevan,Weyburn,Warman,Lloydminster,Martensville,Melfort,Humboldt,Meadow Lake,Kindersley",
};

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\bsaint\b/g, "st")
    .replace(/\bst\./g, "st")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

type City = { name: string; key: string; state: string };

const INDEX: City[] = Object.entries(CITIES).flatMap(([state, list]) =>
  Array.from(new Set(list.split(",").map((c) => c.trim()).filter(Boolean))).map((name) => ({
    name,
    key: fold(name),
    state,
  }))
);

export type CityHit = { name: string; state: string };

/**
 * The cities a search names. "dallas" or "Dallas, TX" -> Dallas, TX;
 * "springf" -> every Springfield. A query of under three letters, or one
 * naming no listed city, gives none. A trailing ", ST" narrows to that state.
 */
export function citiesFor(query: string): CityHit[] {
  const raw = query.trim();
  const m = raw.match(/^(.*?)[,\s]+([A-Za-z]{2})$/);
  const stateHint = m && CITIES[m[2].toUpperCase()] ? m[2].toUpperCase() : null;
  const q = fold(stateHint ? m![1] : raw);
  if (q.length < 3) return [];
  const exact = INDEX.filter((c) => c.key === q);
  const hits = (exact.length ? exact : INDEX.filter((c) => c.key.startsWith(q))).filter(
    (c) => !stateHint || c.state === stateHint
  );
  const seen = new Set<string>();
  const out: CityHit[] = [];
  for (const c of hits) {
    const k = `${c.key}|${c.state}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ name: c.name, state: c.state });
  }
  return out.slice(0, 12);
}

/* ── Anything typed that names a place ─────────────────────────────────────
 * A project address, a ZIP or postal code, a state (code or name) or a town,
 * turned into the states it is in. "1200 Smith St, Houston, TX 77002" -> TX.
 * `exact` is false for a town found only by its first letters ("Gulf" ->
 * Gulfport): the list leans on those only when nothing else matches. */


export type Place = { label: string; state: string; exact: boolean };

// First three digits of a US ZIP -> state.
const ZIP3: [number, number, string][] = [
  [5, 5, "NY"], [6, 7, "PR"], [8, 8, "VI"], [9, 9, "PR"], [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"],
  [39, 49, "ME"], [50, 54, "VT"], [55, 55, "MA"], [56, 59, "VT"], [60, 69, "CT"], [70, 89, "NJ"],
  [100, 149, "NY"], [150, 196, "PA"], [197, 199, "DE"], [200, 200, "DC"], [201, 201, "VA"], [202, 205, "DC"],
  [206, 219, "MD"], [220, 246, "VA"], [247, 268, "WV"], [270, 289, "NC"], [290, 299, "SC"], [300, 319, "GA"],
  [320, 339, "FL"], [341, 349, "FL"], [350, 369, "AL"], [370, 385, "TN"], [386, 397, "MS"], [398, 399, "GA"],
  [400, 427, "KY"], [430, 458, "OH"], [460, 479, "IN"], [480, 499, "MI"], [500, 528, "IA"], [530, 549, "WI"],
  [550, 567, "MN"], [569, 569, "DC"], [570, 577, "SD"], [580, 588, "ND"], [590, 599, "MT"], [600, 629, "IL"],
  [630, 658, "MO"], [660, 679, "KS"], [680, 693, "NE"], [700, 714, "LA"], [716, 729, "AR"], [730, 732, "OK"],
  [733, 733, "TX"], [734, 749, "OK"], [750, 799, "TX"], [800, 816, "CO"], [820, 831, "WY"], [832, 838, "ID"],
  [840, 847, "UT"], [850, 865, "AZ"], [870, 884, "NM"], [885, 885, "TX"], [889, 898, "NV"], [900, 961, "CA"],
  [967, 968, "HI"], [970, 979, "OR"], [980, 994, "WA"], [995, 999, "AK"],
];

// First letter of a Canadian postal code -> province.
const POSTAL: Record<string, string> = {
  A: "NL", B: "NS", C: "PE", E: "NB", G: "QC", H: "QC", J: "QC", K: "ON", L: "ON", M: "ON", N: "ON", P: "ON",
  R: "MB", S: "SK", T: "AB", V: "BC", X: "NT", Y: "YT",
};

function zipState(zip: string): string | null {
  const n = Number(zip.slice(0, 3));
  return ZIP3.find(([lo, hi]) => n >= lo && n <= hi)?.[2] ?? null;
}

const nameOf = (code: string) => REGION_NAMES[code] || code;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function placesFor(query: string): Place[] {
  const raw = query.trim();
  if (!raw) return [];
  const out = new Map<string, Place>();
  const preciseCodes = new Set<string>();
  const add = (label: string, state: string, exact = true) => {
    const k = `${label.toLowerCase()}|${state}`;
    if (!out.has(k)) out.set(k, { label, state, exact });
  };

  // ZIP codes (ZIP+4 too) and Canadian postal codes are as precise as it gets.
  for (const m of raw.matchAll(/\b(\d{5})(?:-\d{4})?\b/g)) {
    const st = zipState(m[1]);
    if (st) {
      add(m[1], st);
      preciseCodes.add(st);
    }
  }
  for (const m of raw.matchAll(/\b([A-Za-z])\d[A-Za-z]\s?\d[A-Za-z]\d\b/g)) {
    const st = POSTAL[m[1].toUpperCase()];
    if (st) {
      add(m[0].toUpperCase(), st);
      preciseCodes.add(st);
    }
  }

  // A state code: the whole query ("tx"), or written as in an address
  // (", TX" / "TX 77002"). Capitals only inside longer text, so "in" or "me"
  // in a name isn't read as Indiana or Maine.
  if (/^[A-Za-z]{2}$/.test(raw) && REGION_NAMES[raw.toUpperCase()]) add(nameOf(raw.toUpperCase()), raw.toUpperCase());
  for (const m of raw.matchAll(/(?:^|[,\s])([A-Z]{2})(?=\s+\d{5}|\s*,|\s*$)/g)) {
    if (REGION_NAMES[m[1]] && raw.length > 2) {
      add(nameOf(m[1]), m[1]);
      preciseCodes.add(m[1]);
    }
  }

  // A state or province by name.
  for (const [code, name] of Object.entries(REGION_NAMES)) {
    if (new RegExp(`\\b${escapeRe(name)}\\b`, "i").test(raw)) add(name, code);
  }

  // Towns: each comma-separated part with no digits in it (a street line has
  // a number), or the whole query.
  const parts = raw.includes(",") ? raw.split(",").map((p) => p.trim()) : [raw];
  for (const part of parts) {
    if (!part || /\d/.test(part)) continue;
    const exactHits = citiesFor(part).filter((c) => fold(c.name) === fold(part.replace(/\s+[A-Za-z]{2}$/, "")) || fold(c.name) === fold(part));
    const hits = exactHits.length ? exactHits : citiesFor(part);
    for (const c of hits) add(`${c.name}, ${c.state}`, c.state, exactHits.length > 0);
  }

  // A ZIP, postal code or state code says which state; a town or state name
  // that disagrees ("Kansas" inside "Kansas City, MO") is dropped.
  const all = [...out.values()];
  return preciseCodes.size ? all.filter((p) => preciseCodes.has(p.state)) : all;
}
