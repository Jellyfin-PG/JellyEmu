using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;

namespace JellyEmu
{
    public class PlatformResolver
    {
        private static readonly Regex TokenRegex =
            new(@"[\[\(]([^\]\)]+)[\]\)]", RegexOptions.Compiled | RegexOptions.IgnoreCase);

        public static readonly Dictionary<string, string> RegionAliases =
            new(StringComparer.OrdinalIgnoreCase)
            {
                { "usa", "USA" }, { "us", "USA" }, { "ntsc-u", "USA" }, { "u", "USA" }, { "america", "USA" }, { "north america", "USA" },
                { "europe", "Europe" }, { "eur", "Europe" }, { "pal", "Europe" }, { "e", "Europe" }, { "eu", "Europe" }, { "uk", "Europe" },
                { "japan", "Japan" }, { "jpn", "Japan" }, { "jp", "Japan" }, { "j", "Japan" }, { "ntsc-j", "Japan" },
                { "world", "World" }, { "w", "World" },
                { "australia", "Australia" }, { "aus", "Australia" }, { "brazil", "Brazil" }, { "bra", "Brazil" }, { "br", "Brazil" },
                { "canada", "Canada" }, { "can", "Canada" }, { "china", "China" }, { "chn", "China" }, { "cn", "China" },
                { "france", "France" }, { "fra", "France" }, { "f", "France" }, { "fr", "France" }, { "germany", "Germany" },
                { "ger", "Germany" }, { "deu", "Germany" }, { "de", "Germany" }, { "italy", "Italy" }, { "ita", "Italy" }, { "it", "Italy" },
                { "korea", "Korea" }, { "kor", "Korea" }, { "k", "Korea" }, { "kr", "Korea" }, { "netherlands", "Netherlands" },
                { "ned", "Netherlands" }, { "nl", "Netherlands" }, { "russia", "Russia" }, { "rus", "Russia" }, { "ru", "Russia" }, { "spain", "Spain" },
                { "spa", "Spain" }, { "esp", "Spain" }, { "es", "Spain" }, { "sweden", "Sweden" }, { "swe", "Sweden" },
                { "asia", "Asia" }, { "scandinavia", "Scandinavia" },
                { "unlicensed", "Unlicensed" }, { "unl", "Unlicensed" }, { "proto", "Prototype" },
                { "prototype", "Prototype" }, { "demo", "Demo" }, { "sample", "Sample" },
            };

        public static IEnumerable<string> ResolveRegions(string? path)
        {
            var regions = new List<string>();
            if (string.IsNullOrEmpty(path)) return regions;
            var fileName = Path.GetFileNameWithoutExtension(path) ?? string.Empty;
            foreach (Match m in TokenRegex.Matches(fileName))
            {
                var inner = m.Groups[1].Value.Trim();
                foreach (var part in inner.Split(',', StringSplitOptions.TrimEntries))
                {
                    if (RegionAliases.TryGetValue(part, out var region))
                    {
                        if (!regions.Contains(region)) regions.Add(region);
                    }
                }
            }
            return regions;
        }

        [Obsolete("Use ResolveRegions instead")]
        public static string? ResolveRegion(string? path) => ResolveRegions(path).FirstOrDefault();

        private static readonly Regex DiscTokenRegex = new(
            @"(?:[\[\(]\s*dis[ck]\s*([1-9IVX]{1,4})\s*[\]\)]|(?<![a-zA-Z])dis[ck]\s*([1-9IVX]{1,4})(?![a-zA-Z0-9]))",
            RegexOptions.Compiled | RegexOptions.IgnoreCase);

        private static string? NormaliseDiscLabel(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return null;
            if (int.TryParse(raw, out var n)) return $"Disc {n}";
            return raw.ToUpperInvariant() switch
            {
                "I" => "Disc 1", "II" => "Disc 2", "III" => "Disc 3", "IV" => "Disc 4",
                "V" => "Disc 5", "VI" => "Disc 6", "VII" => "Disc 7", "VIII" => "Disc 8",
                _ => $"Disc {raw.ToUpperInvariant()}"
            };
        }

        public static string? ResolveDisc(string? path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            var fileName = Path.GetFileNameWithoutExtension(path) ?? string.Empty;
            var m = DiscTokenRegex.Match(fileName);
            if (!m.Success) return null;
            var raw = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
            return NormaliseDiscLabel(raw.Trim());
        }

        public static readonly Dictionary<string, string> Aliases =
            new(StringComparer.OrdinalIgnoreCase)
            {
                // NES
                { "nes", "NES" }, { "famicom", "NES" }, { "nintendo", "NES" }, { "nintendo entertainment system", "NES" },
                { "family computer disk system", "NES" }, { "famicom disk system", "NES" }, { "fds", "NES" },
                // SNES
                { "snes", "SNES" }, { "super nintendo", "SNES" }, { "super famicom", "SNES" }, { "supernintendo", "SNES" }, { "super nintendo entertainment system", "SNES" },
                // N64
                { "n64", "N64" }, { "nintendo 64", "N64" }, { "nintendo64", "N64" }, { "nintendo 64dd", "N64" }, { "64dd", "N64" },
                // Game Boy / GBC
                { "gb", "Game Boy" }, { "game boy", "Game Boy" }, { "gameboy", "Game Boy" },
                { "gbc", "Game Boy Color" }, { "game boy color", "Game Boy Color" }, { "gameboy color", "Game Boy Color" }, { "gameboycolor", "Game Boy Color" },
                // GBA
                { "gba", "Game Boy Advance" }, { "game boy advance", "Game Boy Advance" }, { "gameboy advance", "Game Boy Advance" }, { "gameboyadvance", "Game Boy Advance" },
                // NDS
                { "nds", "Nintendo DS" }, { "nintendo ds", "Nintendo DS" }, { "ds", "Nintendo DS" }, { "nintendods", "Nintendo DS" },
                // Virtual Boy
                { "vb", "Virtual Boy" }, { "virtual boy", "Virtual Boy" }, { "virtualboy", "Virtual Boy" },
                // Master System
                { "sms", "Master System" }, { "master system", "Master System" }, { "sega master system", "Master System" }, { "mastersystem", "Master System" }, { "master system - mark iii", "Master System" },
                // Game Gear
                { "gg", "Game Gear" }, { "game gear", "Game Gear" }, { "sega game gear", "Game Gear" }, { "gamegear", "Game Gear" },
                // Genesis / Mega Drive
                { "genesis", "Sega Genesis" }, { "sega genesis", "Sega Genesis" }, { "megadrive", "Sega Genesis" }, { "mega drive", "Sega Genesis" }, { "sega mega drive", "Sega Genesis" }, { "mega drive - genesis", "Sega Genesis" }, { "md", "Sega Genesis" },
                // Sega CD
                { "sega cd", "Sega CD" }, { "segacd", "Sega CD" }, { "mega cd", "Sega CD" }, { "sega-cd", "Sega CD" }, { "mega cd - sega cd", "Sega CD" }, { "mega-cd - sega cd", "Sega CD" },
                // Sega 32X
                { "32x", "Sega 32X" }, { "sega 32x", "Sega 32X" },
                // Sega Saturn
                { "ss", "Sega Saturn"}, { "saturn", "Sega Saturn" }, { "sega saturn", "Sega Saturn" }, { "segasaturn", "Sega Saturn" },
                // PlayStation
                { "psx", "PlayStation" }, { "ps1", "PlayStation" }, { "playstation", "PlayStation" }, { "playstation 1", "PlayStation" }, { "ps one", "PlayStation" }, { "playstation1", "PlayStation" }, { "play station", "PlayStation" }, { "play station 1", "PlayStation" },
                // PlayStation 2
                { "ps2", "PlayStation 2" }, { "playstation 2", "PlayStation 2" }, { "playstation2", "PlayStation 2" }, { "ps 2", "PlayStation 2" }, { "play station 2", "PlayStation 2" }, { "sony playstation 2", "PlayStation 2" }, { "sony playstation2", "PlayStation 2" }, { "sony ps2", "PlayStation 2" },
                // Atari
                { "atari 2600", "Atari 2600" }, { "2600", "Atari 2600" }, { "atari 7800", "Atari 7800" }, { "7800", "Atari 7800" },
                { "lynx", "Atari Lynx" }, { "atari lynx", "Atari Lynx" }, { "jaguar", "Atari Jaguar" }, { "atari jaguar", "Atari Jaguar" },
                // WonderSwan
                { "ws", "WonderSwan" }, { "wonderswan", "WonderSwan" }, { "wonder swan", "WonderSwan" },
                { "wsc", "WonderSwan" }, { "wonderswan color", "WonderSwan" }, { "wonder swan color", "WonderSwan" },
                // TurboGrafx
                { "pce", "TurboGrafx-16" }, { "turbografx", "TurboGrafx-16" }, { "turbografx-16", "TurboGrafx-16" }, { "turbografx 16", "TurboGrafx-16" }, { "pc engine", "TurboGrafx-16" }, { "pcengine", "TurboGrafx-16" },
                { "pc engine - turbografx-16", "TurboGrafx-16" }, { "pc engine cd", "TurboGrafx-16" }, { "pc engine cd - turbografx-cd", "TurboGrafx-16" }, { "turbografx-cd", "TurboGrafx-16" }, { "turbografx cd", "TurboGrafx-16" }, { "supergrafx", "TurboGrafx-16" }, { "pc engine supergrafx", "TurboGrafx-16" },
                // ColecoVision
                { "coleco", "ColecoVision" }, { "colecovision", "ColecoVision" },
                // Magnavox Odyssey 2
                { "odyssey", "Magnavox Odyssey 2" }, { "odyssey2", "Magnavox Odyssey 2" }, { "odyssey 2", "Magnavox Odyssey 2" },
                { "magnavox odyssey", "Magnavox Odyssey 2" }, { "magnavox odyssey 2", "Magnavox Odyssey 2" },
                { "magnavox - odyssey2", "Magnavox Odyssey 2" }, { "videopac", "Magnavox Odyssey 2" }, { "o2em", "Magnavox Odyssey 2" },
                // NeoGeo Pocket
                { "ngp", "NeoGeo Pocket" }, { "neogeo pocket", "NeoGeo Pocket" }, { "neo geo pocket", "NeoGeo Pocket" }, { "ngpc", "NeoGeo Pocket" },
                // DOS / PC
                { "dos", "DOS" }, { "ms-dos", "DOS" }, { "msdos", "DOS" }, { "pc dos", "DOS" },
                // Arcade
                { "arcade", "Arcade" }, { "fbneo", "Arcade" }, { "finalburn neo", "Arcade" }, { "neogeo", "Arcade" }, { "neo geo", "Arcade" },
                { "mame", "MAME 2003" }, { "mame 2003", "MAME 2003" }, { "mame2003", "MAME 2003" },
                // PSP
                { "psp", "PSP" }, { "playstation portable", "PSP" }, { "play station portable", "PSP" },
                // 3DO
                { "3do", "3DO" }, { "3do interactive multiplayer", "3DO" }, { "panasonic 3do", "3DO" },
                // Atari 5200
                { "atari 5200", "Atari 5200" }, { "5200", "Atari 5200" },
                // Commodore
                { "amiga", "Commodore Amiga" }, { "commodore amiga", "Commodore Amiga" }, { "cd32", "Commodore Amiga" }, { "puae", "Commodore Amiga" },
                { "c64", "Commodore 64" }, { "commodore 64", "Commodore 64" },
                { "c128", "Commodore 128" }, { "commodore 128", "Commodore 128" },
                { "pet", "Commodore PET" }, { "commodore pet", "Commodore PET" },
                { "plus4", "Commodore Plus/4" }, { "plus/4", "Commodore Plus/4" }, { "commodore plus/4", "Commodore Plus/4" },
                { "vic20", "Commodore VIC-20" }, { "vic-20", "Commodore VIC-20" }, { "commodore vic-20", "Commodore VIC-20" },
                { "scpu64", "Commodore SuperCPU" }, { "commodore supercpu", "Commodore SuperCPU" },
                // PC-FX
                { "pc-fx", "PC-FX" }, { "pcfx", "PC-FX" }, { "nec pc-fx", "PC-FX" }, { "pc-fx & pc-fxga", "PC-FX" },
                // Nintendo 3DS
                { "3ds", "Nintendo 3DS" }, { "nintendo 3ds", "Nintendo 3DS" }, { "nintendo3ds", "Nintendo 3DS" },
                // Pico 8
                { "pico-8", "PICO-8" }, { "pico8", "PICO-8" }, { "pico 8", "PICO-8" }, { "pico", "PICO-8" },
                // Flash
                { "flash", "Flash" }, { "adobe flash", "Flash" }, { "macromedia flash", "Flash" }, { "swf", "Flash" },
                // Fairchild Channel F
                { "fairchild channel f", "Fairchild Channel F" }, { "channel f", "Fairchild Channel F" },
                { "channelf", "Fairchild Channel F" }, { "fairchild", "Fairchild Channel F" }, { "freechaf", "Fairchild Channel F" },
                // Intellivision / Vectrex / Game & Watch
                { "intellivision", "Intellivision" }, { "intv", "Intellivision" }, { "freeintv", "Intellivision" },
                { "vectrex", "Vectrex" }, { "vecx", "Vectrex" },
                { "game and watch", "Game & Watch" }, { "game & watch", "Game & Watch" }, { "gw", "Game & Watch" },
                // Retro Computers & Handhelds
                { "pc-88", "PC-88" }, { "pc88", "PC-88" }, { "pc-8800", "PC-88" }, { "quasi88", "PC-88" },
                { "thomson", "Thomson MO/TO" }, { "thomson mo/to", "Thomson MO/TO" }, { "theodore", "Thomson MO/TO" },
                { "sharp x1", "Sharp X1" }, { "x1", "Sharp X1" },
                { "palmos", "Palm OS" }, { "palm os", "Palm OS" },
                { "ti83", "TI-83" }, { "ti-83", "TI-83" },
                { "galaksija", "Galaksija" },
                { "p2000", "Philips P2000T" }, { "philips p2000t", "Philips P2000T" },
                // Fantasy Consoles & Engines
                { "tic80", "TIC-80" }, { "tic-80", "TIC-80" },
                { "chip8", "CHIP-8" }, { "chip-8", "CHIP-8" },
                { "lowresnx", "LowRes NX" }, { "lowres nx", "LowRes NX" },
                { "microw8", "MicroW8" }, { "uw8", "MicroW8" },
                { "vaporspec", "VaporSpec" },
                { "uzebox", "Uzebox" }, { "uzem", "Uzebox" },
                { "chailove", "ChaiLove" },
                { "lutro", "Lutro" },
                { "love", "LÖVE" }, { "love2d", "LÖVE" },
                { "scummvm", "ScummVM" },
                // CD-i / Neo Geo CD / Other RetroKit Systems
                { "cdi", "Philips CD-i" }, { "cd-i", "Philips CD-i" }, { "philips cdi", "Philips CD-i" }, { "philips cd-i", "Philips CD-i" }, { "same_cdi", "Philips CD-i" },
                { "neocd", "Neo Geo CD" }, { "neogeocd", "Neo Geo CD" }, { "neo geo cd", "Neo Geo CD" }, { "snk neo geo cd", "Neo Geo CD" },
                { "wasm4", "WASM-4" }, { "wasm-4", "WASM-4" },
                { "arduboy", "Arduboy" }, { "ardens", "Arduboy" }, { "arduous", "Arduboy" },
                { "tamagotchi", "Tamagotchi" }, { "tamalibretro", "Tamagotchi" },
                { "bk", "Elektronika BK" }, { "bk-0010", "Elektronika BK" }, { "elektronika bk", "Elektronika BK" },
                { "mac ii", "Macintosh II" }, { "macintosh ii", "Macintosh II" }, { "macintosh", "Macintosh II" }, { "minivmac", "Macintosh II" },
                // Standalone Game Engines / Ports
                { "wolf3d", "Wolfenstein 3D" }, { "wolfenstein 3d", "Wolfenstein 3D" }, { "ecwolf", "Wolfenstein 3D" },
                { "cavestory", "Cave Story" }, { "cave story", "Cave Story" }, { "nxengine", "Cave Story" },
                { "prboom", "Doom" },
                { "tyrquake", "Quake" },
                { "vitaquake2", "Quake II" },
                { "xrick", "Rick Dangerous" }, { "rick dangerous", "Rick Dangerous" },
                { "mrboom", "Mr.Boom" },
                { "jumpnbump", "Jump 'n Bump" },
                { "anarch", "Anarch" },
                { "craft", "Craft" },
                { "gong", "Gong" },
                { "2048", "2048" },
                // GameCube
                { "gamecube", "GameCube" }, { "nintendo gamecube", "GameCube" }, { "gc", "GameCube" },
                // Dreamcast
                { "dreamcast", "Dreamcast" }, { "dc", "Dreamcast" }, { "sega dreamcast", "Dreamcast" },
            };

        private static readonly Dictionary<string, string> UnambiguousExtensions =
            new(StringComparer.OrdinalIgnoreCase)
            {
                { ".nes", "NES" }, { ".fds", "NES" }, { ".unf", "NES" }, { ".unif", "NES" },
                { ".smc", "SNES" }, { ".sfc", "SNES" }, { ".swc", "SNES" }, { ".fig", "SNES" },
                { ".z64", "N64" }, { ".n64", "N64" }, { ".v64", "N64" },
                { ".gb",  "Game Boy" }, { ".gbc", "Game Boy Color" }, { ".gba", "Game Boy Advance" },
                { ".nds", "Nintendo DS" }, { ".vb",  "Virtual Boy" }, { ".sms", "Master System" }, { ".gg",  "Game Gear" },
                { ".md",  "Sega Genesis" }, { ".smd", "Sega Genesis" }, { ".gen", "Sega Genesis" }, { ".68k", "Sega Genesis" }, { ".sgd", "Sega Genesis" },
                { ".32x", "Sega 32X" }, { ".a26", "Atari 2600" }, { ".a78", "Atari 7800" }, { ".lnx", "Atari Lynx" },
                { ".jag", "Atari Jaguar" }, { ".j64", "Atari Jaguar" }, { ".ws",  "WonderSwan" }, { ".wsc", "WonderSwan" },
                { ".pce", "TurboGrafx-16" }, { ".col", "ColecoVision" }, { ".cv", "ColecoVision" },
                { ".ngp", "NeoGeo Pocket" }, { ".ngc", "NeoGeo Pocket" }, { ".cso", "PSP" }, { ".p8", "PICO-8" },
                { ".3ds", "Nintendo 3DS" }, { ".cci", "Nintendo 3DS" }, { ".cia", "Nintendo 3DS" }, { ".3dsx", "Nintendo 3DS" }, { ".cxi", "Nintendo 3DS" }, { ".axf", "Nintendo 3DS" },
                { ".swf", "Flash" }, { ".spl", "Flash" },
                { ".gcm", "GameCube" }, { ".gcz", "GameCube" }, { ".wia", "GameCube" }, { ".dol", "GameCube" }, { ".ciso", "GameCube" },
                { ".isz", "PlayStation 2" },
                { ".prx", "PSP" },
                { ".chf", "Fairchild Channel F" },
                { ".a52", "Atari 5200" },
                { ".int", "Intellivision" },
                { ".vec", "Vectrex" },
                { ".vboy", "Virtual Boy" },
                { ".sgx", "TurboGrafx-16" }, { ".ccd", "TurboGrafx-16" },
                { ".sg", "Master System" },
                { ".lha", "Commodore Amiga" }, { ".hsp", "Commodore Amiga" },
                { ".g64", "Commodore 64" }, { ".d81", "Commodore 64" },
                { ".mgw", "Game & Watch" },
                { ".d88", "PC-88" }, { ".t88", "PC-88" },
                { ".fd", "Thomson MO/TO" }, { ".k7", "Thomson MO/TO" }, { ".sap", "Thomson MO/TO" },
                { ".2d", "Sharp X1" }, { ".2hd", "Sharp X1" },
                { ".prc", "Palm OS" }, { ".pqa", "Palm OS" },
                { ".83p", "TI-83" }, { ".8xp", "TI-83" },
                { ".gtp", "Galaksija" },
                { ".cas", "Philips P2000T" },
                { ".tic", "TIC-80" },
                { ".ch8", "CHIP-8" },
                { ".nx", "LowRes NX" },
                { ".uw8", "MicroW8" },
                { ".vaporspec", "VaporSpec" },
                { ".uze", "Uzebox" },
                { ".chai", "ChaiLove" }, { ".chailove", "ChaiLove" },
                { ".lutro", "Lutro" },
                { ".love", "LÖVE" },
                { ".scummvm", "ScummVM" },
                { ".dos", "DOS" },
                { ".wl6", "Wolfenstein 3D" }, { ".n3d", "Wolfenstein 3D" }, { ".sod", "Wolfenstein 3D" },
                { ".doukutsu", "Cave Story" },
                { ".mrboom", "Mr.Boom" },
                { ".anarch", "Anarch" },
                { ".craft", "Craft" },
                { ".gong", "Gong" },
                { ".2048", "2048" },
            };

        public static readonly Dictionary<string, string> LibraryOnlyAliases =
            new(StringComparer.OrdinalIgnoreCase)
            {
                { "ps3", "PlayStation 3" }, { "playstation 3", "PlayStation 3" }, { "play station 3", "PlayStation 3" },
                { "xbox", "Xbox" }, { "xbox 360", "Xbox 360" }, { "x360", "Xbox 360" },
                { "wii", "Wii" }, { "nintendo wii", "Wii" }, { "wii u", "Wii U" }, { "wiiu", "Wii U" },
                // Nintendo Switch
                { "switch", "Nintendo Switch" }, { "nintendo switch", "Nintendo Switch" },
                { "switch 1", "Nintendo Switch" }, { "switch1", "Nintendo Switch" },
                { "nintendo switch 1", "Nintendo Switch" }, { "nintendo switch1", "Nintendo Switch" },
                { "nx", "Nintendo Switch" }, { "ns", "Nintendo Switch" },
                // Nintendo Switch 2
                { "switch 2", "Nintendo Switch 2" }, { "switch2", "Nintendo Switch 2" },
                { "nintendo switch 2", "Nintendo Switch 2" }, { "nintendo switch2", "Nintendo Switch 2" },
                { "nx2", "Nintendo Switch 2" }, { "ns2", "Nintendo Switch 2" },
                { "psvita", "PlayStation Vita" }, { "ps vita", "PlayStation Vita" }, { "playstation vita", "PlayStation Vita" }, { "play station vita", "PlayStation Vita" },
                { "windows", "Windows" }, { "win", "Windows" },
                { "linux", "Linux" },
                { "macos", "MacOS" }, { "mac", "MacOS" }, { "osx", "MacOS" }, { "mac os", "MacOS" }, { "mac os x", "MacOS" },
                { "android", "Android" },
            };

        internal static readonly Dictionary<string, string> LibraryOnlyExtensions =
            new(StringComparer.OrdinalIgnoreCase)
            {
                { ".rvz", "Wii" },
                { ".wbfs", "Wii" }, { ".wad", "Wii" }, { ".xex", "Xbox 360" },
                { ".xiso", "Xbox" }, { ".vpk", "PlayStation Vita" },
                { ".nsp", "Nintendo Switch" }, { ".xci", "Nintendo Switch" }, { ".nsz", "Nintendo Switch" }, { ".xcz", "Nintendo Switch" },
                { ".nup", "Nintendo Switch 2" },
                { ".exe", "Windows" }, { ".msi", "Windows" },
                { ".appimage", "Linux" }, { ".deb", "Linux" }, { ".flatpak", "Linux" }, { ".snap", "Linux" }, { ".sh", "Linux" }, { ".x86_64", "Linux" }, { ".x86", "Linux" },
                { ".app", "MacOS" }, { ".dmg", "MacOS" }, { ".pkg", "MacOS" },
                { ".apk", "Android" }, { ".xapk", "Android" },
            };

        public static bool IsUnsupportedPlatform(string? tag)
        {
            if (string.IsNullOrEmpty(tag)) return false;
            return LibraryOnlyAliases.Values.Contains(tag, StringComparer.OrdinalIgnoreCase);
        }

        public static bool IsEjsSupported(string? tag)
        {
            if (string.IsNullOrEmpty(tag) || tag == "Unknown") return false;
            return !IsUnsupportedPlatform(tag);
        }

        private readonly ILogger<PlatformResolver> _logger;

        public PlatformResolver(ILogger<PlatformResolver> logger)
        {
            _logger = logger;
        }

        /// <summary>
        /// Global platform resolution engine. Checks brackets, folders, and extensions in sequence.
        /// </summary>
        public string Resolve(string? path)
        {
            if (string.IsNullOrEmpty(path)) return "Unknown";
            return ResolvePlatform(path, Path.GetFileName(path));
        }

        /// <summary>
        /// Advanced resolution that can analyze both a path and a standalone name (for manual search).
        /// </summary>
        public string ResolvePlatform(string? path, string? name)
        {
            var nameToTarget = name ?? (path != null ? Path.GetFileName(path) : null);
            if (!string.IsNullOrEmpty(nameToTarget))
            {
                var fromToken = MatchAliasFromTokens(nameToTarget);
                if (fromToken != null) return fromToken;
            }

            if (!string.IsNullOrEmpty(path))
            {
                var normalizedPath = path.Replace(Path.DirectorySeparatorChar == '/' ? '\\' : '/', Path.DirectorySeparatorChar);
                var dirPath = Path.GetDirectoryName(normalizedPath);
                if (!string.IsNullOrEmpty(dirPath))
                {
                    var fromFolder = MatchAliasFromFolders(dirPath);
                    if (fromFolder != null) return fromFolder;
                }
            }

            if (!string.IsNullOrEmpty(path))
            {
                var ext = Path.GetExtension(path);
                if (!string.IsNullOrEmpty(ext))
                {
                    if (UnambiguousExtensions.TryGetValue(ext, out var extTag)) return extTag;
                    if (LibraryOnlyExtensions.TryGetValue(ext, out var libTag)) return libTag;
                    if (string.Equals(ext, ".zip", StringComparison.OrdinalIgnoreCase) && File.Exists(path))
                    {
                        try
                        {
                            using var zip = System.IO.Compression.ZipFile.OpenRead(path);
                            foreach (var entry in zip.Entries)
                            {
                                var innerExt = Path.GetExtension(entry.FullName);
                                if (string.IsNullOrEmpty(innerExt)) continue;
                                if (UnambiguousExtensions.TryGetValue(innerExt, out var innerTag)) return innerTag;
                                if (LibraryOnlyExtensions.TryGetValue(innerExt, out var innerLibTag)) return innerLibTag;
                            }
                        }
                        catch { }
                    }
                }
            }

            return "Unknown";
        }

        public static string CleanDisplayName(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return raw;
            var result = TokenRegex.Replace(raw, m =>
            {
                var inner = m.Groups[1].Value.Trim();
                if (inner.StartsWith("igdb-", StringComparison.OrdinalIgnoreCase) ||
                    inner.StartsWith("rawg-", StringComparison.OrdinalIgnoreCase)) return "";
                if (Aliases.ContainsKey(inner) || LibraryOnlyAliases.ContainsKey(inner)) return "";
                var allParts = inner.Split(',', StringSplitOptions.TrimEntries);
                if (allParts.Length > 0 && allParts.All(p => RegionAliases.ContainsKey(p) || Aliases.ContainsKey(p) || LibraryOnlyAliases.ContainsKey(p))) return "";
                if (DiscTokenRegex.IsMatch("(" + inner + ")")) return "";
                return m.Value;
            });
            result = DiscTokenRegex.Replace(result, "");
            return Regex.Replace(result, @"\s+", " ").Trim();
        }

        private static string? MatchAliasFromTokens(string fileName)
        {
            foreach (Match m in TokenRegex.Matches(fileName))
            {
                var inner = m.Groups[1].Value.Trim();
                if (inner.StartsWith("igdb-", StringComparison.OrdinalIgnoreCase) ||
                    inner.StartsWith("rawg-", StringComparison.OrdinalIgnoreCase)) continue;

                // Decompose comma-separated tokens like (USA, GBC)
                var parts = inner.Split(',', StringSplitOptions.TrimEntries);
                foreach (var part in parts)
                {
                    if (RegionAliases.ContainsKey(part)) continue;
                    if (Aliases.TryGetValue(part, out var tag)) return tag;
                    if (LibraryOnlyAliases.TryGetValue(part, out var libTag)) return libTag;
                }
            }
            return null;
        }

        private static string? MatchAliasFromFolders(string dirPath)
        {
            if (string.IsNullOrEmpty(dirPath)) return null;
            var normalizedPath = dirPath.Replace(Path.DirectorySeparatorChar == '/' ? '\\' : '/', Path.DirectorySeparatorChar);
            var dir = new DirectoryInfo(normalizedPath);

            var brandPrefixRegex = new Regex(@"^(?:sony|nintendo|sega|atari|nec|commodore|snk|adobe|macromedia)\s+(?=\S)|^(?:sony|nintendo|sega|atari|nec|commodore|snk|adobe|macromedia)\s*-\s*(?=\S)", RegexOptions.Compiled | RegexOptions.IgnoreCase);

            for (int depth = 0; depth < 3 && dir != null; depth++, dir = dir.Parent)
            {
                var folderName = dir.Name;

                var folderClean = brandPrefixRegex.Replace(folderName, "").Trim();

                if (Aliases.TryGetValue(folderClean, out var tag)) return tag;
                if (LibraryOnlyAliases.TryGetValue(folderClean, out var libTag)) return libTag;

                var folderCollapsed = Regex.Replace(folderClean, @"\s+", "", RegexOptions.None);

                static string CollapseSpaces(string s) => Regex.Replace(s, @"\s+", "");

                bool KeywordMatch(string folder, string folderCol, string aliasKey)
                {
                    if (string.Equals(aliasKey, "nintendo", StringComparison.OrdinalIgnoreCase))
                    {
                        var specificNintendoKeys = new[] {
                            "game boy", "gameboy", "gb", "gbc", "gba", "ds", "nds", "n64",
                            "snes", "super nintendo", "super famicom", "virtual boy", "vb",
                            "gamecube", "wii", "3ds", "switch"
                        };
                        foreach (var key in specificNintendoKeys)
                        {
                            if (folder.Contains(key, StringComparison.OrdinalIgnoreCase) ||
                                folderCol.Contains(CollapseSpaces(key), StringComparison.OrdinalIgnoreCase))
                            {
                                return false;
                            }
                        }
                    }

                    var idx = folder.IndexOf(aliasKey, StringComparison.OrdinalIgnoreCase);
                    if (idx >= 0)
                    {
                        var before = idx > 0 ? folder[idx - 1] : ' ';
                        var after  = idx + aliasKey.Length < folder.Length ? folder[idx + aliasKey.Length] : ' ';
                        if (!char.IsLetterOrDigit(before) && !char.IsLetterOrDigit(after)) return true;
                    }

                    var aliasCol = CollapseSpaces(aliasKey);
                    if (aliasCol.Length <= 2) return false;
                    var idxCol = folderCol.IndexOf(aliasCol, StringComparison.OrdinalIgnoreCase);
                    if (idxCol >= 0)
                    {
                        var before = idxCol > 0 ? folderCol[idxCol - 1] : ' ';
                        var after  = idxCol + aliasCol.Length < folderCol.Length ? folderCol[idxCol + aliasCol.Length] : ' ';
                        if (!char.IsLetterOrDigit(before) && !char.IsLetterOrDigit(after)) return true;
                    }

                    return false;
                }

                foreach (var kvp in Aliases.OrderByDescending(k => k.Key.Length))
                {
                    if (kvp.Key.Length <= 2) continue;
                    if (KeywordMatch(folderClean, folderCollapsed, kvp.Key)) return kvp.Value;
                }

                foreach (var kvp in LibraryOnlyAliases.OrderByDescending(k => k.Key.Length))
                {
                    if (kvp.Key.Length <= 2) continue;
                    if (KeywordMatch(folderClean, folderCollapsed, kvp.Key)) return kvp.Value;
                }
            }
            return null;
        }

        internal static readonly HashSet<string> AllRomExtensions =
            new(StringComparer.OrdinalIgnoreCase)
            {
                ".nes", ".fds", ".unf", ".unif", ".smc", ".sfc", ".swc", ".fig", ".z64", ".n64", ".v64",
                ".gb",  ".gbc", ".gba", ".nds", ".vb", ".sms", ".gg", ".md",  ".smd", ".gen", ".68k",
                ".sgd", ".32x", ".a26", ".a78", ".lnx", ".jag", ".j64", ".ws",  ".wsc", ".pce",
                ".col", ".cv", ".ngp", ".ngc", ".pbp", ".cue", ".iso", ".chd", ".gdi", ".cdi", ".mdf",
                ".cso", ".zip", ".7z", ".d64", ".t64", ".crt", ".tap", ".prg", ".adf", ".dms", ".ipf",
                ".adz", ".dsk", ".bin", ".3ds", ".cci", ".cia", ".gcm", ".gcz", ".rvz", ".wbfs", ".wad",
                ".xex", ".xiso", ".vpk", ".j3u", ".jstream", ".exe", ".msi", ".elf", ".nrg",
                ".nsp", ".xci", ".nsz", ".xcz", ".nup", ".swf", ".spl",
                ".appimage", ".deb", ".flatpak", ".snap", ".sh", ".x86_64", ".x86",
                ".app", ".dmg", ".pkg", ".apk", ".xapk",
                ".3dsx", ".cxi", ".axf", ".wia", ".dol", ".ciso", ".isz", ".prx",
                ".chf", ".a52", ".int", ".vec", ".vboy", ".sgx", ".ccd", ".sg",
                ".lha", ".hsp", ".g64", ".d81", ".mgw", ".d88", ".t88",
                ".fd", ".k7", ".sap", ".2d", ".2hd", ".prc", ".pqa", ".83p", ".8xp",
                ".gtp", ".cas", ".tic", ".ch8", ".nx", ".uw8", ".vaporspec", ".uze",
                ".chai", ".chailove", ".lutro", ".love", ".scummvm", ".dos",
                ".wl6", ".n3d", ".sod", ".doukutsu", ".mrboom", ".anarch", ".craft", ".gong", ".2048"
            };
    }

    public static class J3uParser
    {
        public static List<string> GetReferencedFiles(string j3uPath)
        {
            var result = new List<string>();
            try
            {
                if (!File.Exists(j3uPath)) return result;
                var dir = Path.GetDirectoryName(j3uPath) ?? string.Empty;
                foreach (var line in File.ReadLines(j3uPath))
                {
                    var trimmed = line.Trim();
                    if (string.IsNullOrWhiteSpace(trimmed) || trimmed.StartsWith("#")) continue;
                    var candidate = Path.IsPathRooted(trimmed) ? trimmed : Path.Combine(dir, trimmed);
                    result.Add(candidate);
                }
            }
            catch { }
            return result;
        }

        public static bool IsReferencedByAnyJ3u(string romPath)
        {
            try
            {
                var dir = Path.GetDirectoryName(romPath) ?? string.Empty;
                var romName = Path.GetFileName(romPath);
                if (string.IsNullOrEmpty(dir)) return false;
                foreach (var j3uFile in Directory.GetFiles(dir, "*.j3u"))
                    foreach (var referenced in GetReferencedFiles(j3uFile))
                        if (string.Equals(Path.GetFileName(referenced), romName, StringComparison.OrdinalIgnoreCase)) return true;
            }
            catch { }
            return false;
        }
    }

    public static class CueParser
    {
        public static List<string> GetReferencedFiles(string cuePath)
        {
            var result = new List<string>();
            try
            {
                var dir = Path.GetDirectoryName(cuePath) ?? string.Empty;
                foreach (var line in File.ReadLines(cuePath))
                {
                    var trimmed = line.TrimStart();
                    if (!trimmed.StartsWith("FILE", StringComparison.OrdinalIgnoreCase)) continue;
                    var rest = trimmed.Substring(4).TrimStart();
                    string fileName;
                    if (rest.StartsWith("\""))
                    {
                        var closing = rest.IndexOf('"', 1);
                        if (closing < 0) continue;
                        fileName = rest.Substring(1, closing - 1);
                    }
                    else
                    {
                        var space = rest.IndexOfAny(new[] { ' ', '\t' });
                        fileName = space >= 0 ? rest.Substring(0, space) : rest;
                    }
                    if (string.IsNullOrWhiteSpace(fileName)) continue;
                    var candidate = Path.IsPathRooted(fileName) ? fileName : Path.Combine(dir, fileName);
                    result.Add(candidate);
                }
            }
            catch { }
            return result;
        }

        private static readonly HashSet<string> AudioExtensions = new(StringComparer.OrdinalIgnoreCase)
        {
            ".mp3", ".m4a", ".m4b", ".mp4", ".wav", ".flac", ".ape", ".ogg", ".wma", ".aac", ".opus"
        };

        public static bool IsReferencedByAnyCue(string binPath)
        {
            try
            {
                var dir = Path.GetDirectoryName(binPath) ?? string.Empty;
                var binName = Path.GetFileName(binPath);
                foreach (var cueFile in Directory.GetFiles(dir, "*.cue"))
                    foreach (var referenced in GetReferencedFiles(cueFile))
                        if (string.Equals(Path.GetFileName(referenced), binName, StringComparison.OrdinalIgnoreCase)) return true;
            }
            catch { }
            return false;
        }

        public static string? GetFirstBinPath(string cuePath)
        {
            foreach (var path in GetReferencedFiles(cuePath))
            {
                if (File.Exists(path))
                {
                    var ext = Path.GetExtension(path);
                    if (!AudioExtensions.Contains(ext))
                        return path;
                }
            }
            return null;
        }

        public static bool HasResolvedBin(string cuePath) => GetFirstBinPath(cuePath) != null;
    }
}