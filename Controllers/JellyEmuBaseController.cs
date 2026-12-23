using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using MediaBrowser.Model.Entities;
using System.IO;
using System.Security;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using LiteDB;
using Microsoft.Extensions.Caching.Memory;

namespace JellyEmu.Controllers
{
    /// <summary>
    /// Shared base for all JellyEmu controllers.
    /// Provides injected services, path helpers, and read/write helpers for
    /// playtime, slot prefs, and full user prefs.
    /// </summary>
    [ApiController]
    public abstract class JellyEmuBaseController : ControllerBase
    {
        protected bool VerifyUser(string userId)
        {
            var authenticatedUserId = User.FindFirstValue("Jellyfin-UserId")
                                   ?? User.FindFirstValue(ClaimTypes.NameIdentifier);

            if (!Guid.TryParse(authenticatedUserId, out var authGuid) ||
                !Guid.TryParse(userId, out var targetGuid) ||
                authGuid != targetGuid)
            {
                return false;
            }
            return true;
        }

        /// <summary>
        /// Gets whether or not the browser should consider the origin trustworthy.
        /// HTTPS or localhost are trustworthy in most browsers. This is important
        /// for determining whether or not to send the
        /// "Cross-Origin-Opener-Policy" header.
        /// </summary>
        protected bool IsTrustworthyOrigin()
        {
            if (Request.IsHttps) return true;

            var proto = Request.Headers["X-Forwarded-Proto"].ToString();
            if (proto.Contains("https", StringComparison.OrdinalIgnoreCase)) return true;

            var host = Request.Host.Host;
            return host.Equals("localhost", StringComparison.OrdinalIgnoreCase)
                || host is "127.0.0.1" or "::1" or "[::1]"
                || host.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>
        /// Gets the configured or proxied base path for the application, e.g. "/jellyfin", or empty string if root.
        /// </summary>
        protected string GetPathBase()
        {
            return Request?.PathBase.HasValue == true
                ? Request.PathBase.Value.TrimEnd('/')
                : string.Empty;
        }

        /// <summary>
        /// Gets the full server base URL including scheme, host, and path base (e.g. "http://localhost:8096/jellyfin").
        /// </summary>
        protected string GetServerBase()
        {
            return $"{Request.Scheme}://{Request.Host}{GetPathBase()}";
        }

        /// <summary>
        /// Converts an app-relative path into a fully qualified path with PathBase prefixed (e.g. "/jellyfin/jellyemu/rom/123").
        /// </summary>
        protected string ToAppUrl(string relativePath)
        {
            var basePrefix = GetPathBase();
            var cleanPath = relativePath.TrimStart('/');
            return string.IsNullOrEmpty(basePrefix)
                ? $"/{cleanPath}"
                : $"{basePrefix}/{cleanPath}";
        }

        /// <summary>
        /// Applies the cross-origin isolation headers.
        /// This is skipped on insecure requests to avoid browser security errors.
        /// </summary>
        protected void ApplyCrossOriginIsolationHeaders()
        {
            if (!IsTrustworthyOrigin()) return;

            Response.Headers["Cross-Origin-Opener-Policy"] = "same-origin";
            Response.Headers["Cross-Origin-Embedder-Policy"] = "require-corp";
            Response.Headers["Cross-Origin-Resource-Policy"] = "cross-origin";
        }

        protected readonly ILibraryManager LibraryManager;
        protected readonly IApplicationPaths AppPaths;
        protected readonly ILogger Logger;
        protected readonly JellyEmuEjsManager EjsManager;
        protected readonly JellyEmuSessionService SessionService;
        protected readonly IHttpClientFactory HttpClientFactory;

        private JellyEmuPreferenceService? _preferenceService;
        protected JellyEmuPreferenceService PreferenceService => _preferenceService ??= 
            HttpContext?.RequestServices?.GetService(typeof(JellyEmuPreferenceService)) as JellyEmuPreferenceService 
            ?? new JellyEmuPreferenceService(AppPaths, null!);

        private IJellyEmuCacheService? _cacheService;
        protected IJellyEmuCacheService CacheService => _cacheService ??=
            HttpContext?.RequestServices?.GetService(typeof(JellyEmuCacheService)) as IJellyEmuCacheService
            ?? new JellyEmuCacheService(new MemoryCache(new MemoryCacheOptions()), null);

        public record CoreInfo(string Core, bool NeedsThreads, string Launcher);

        protected JellyEmuBaseController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory)
        {
            LibraryManager = libraryManager;
            AppPaths = appPaths;
            Logger = logger;
            EjsManager = ejsManager;
            SessionService = sessionService;
            HttpClientFactory = httpClientFactory;
        }

        public record UserPrefs(int Slot, string Shader, int VideoRotation);

        public record UserFullPrefs(
            string Scale,
            string Mute,
            string Controller,
            string Haptics,
            string Autosave,
            string Shader,
            int VideoRotation,
            string Controls,
            string ControllerControls,
            string RaUsername,
            string RaApiKey,
            string VirtualGamepad,
            string VirtualGamepadLefty,
            string PlatformCores = "{}",
            string GameCores = "{}");

        protected static readonly UserFullPrefs DefaultFullPrefs =
            new("fit", "false", "auto", "true", "true", string.Empty, 0, string.Empty, string.Empty, string.Empty, string.Empty, "false", "false", "{}", "{}");

        public record CoreOption(string Id, string Name, bool NeedsThreads);

        public static readonly Dictionary<string, List<CoreOption>> PlatformCoreRegistry =
            new(StringComparer.OrdinalIgnoreCase)
            {
                { "PlayStation", new List<CoreOption>
                    {
                        new("pcsx_rearmed", "PCSX ReARMed", true),
                        new("mednafen_psx_hw", "Beetle PSX HW", true)
                    }
                },
                { "Arcade", new List<CoreOption>
                    {
                        new("fbneo", "FinalBurn Neo", true),
                        new("mame2003_plus", "MAME 2003-Plus", true)
                    }
                },
                { "MAME 2003", new List<CoreOption>
                    {
                        new("mame2003_plus", "MAME 2003-Plus", true),
                        new("mame2003", "MAME 2003", true),
                        new("fbneo", "FinalBurn Neo", true)
                    }
                },
                { "SNES", new List<CoreOption>
                    {
                        new("snes9x", "Snes9x", true)
                    }
                },
                { "NES", new List<CoreOption>
                    {
                        new("nestopia", "Nestopia", true),
                        new("fceumm", "FCEUmm", true)
                    }
                },
                { "N64", new List<CoreOption>
                    {
                        new("mupen64plus_next", "Mupen64Plus Next", true),
                        new("parallel_n64", "ParaLLEl N64", true)
                    }
                },
                { "Game Boy Advance", new List<CoreOption>
                    {
                        new("mgba", "mGBA", true)
                    }
                },
                { "Game Boy", new List<CoreOption>
                    {
                        new("gambatte", "Gambatte", true),
                        new("mgba", "mGBA", true)
                    }
                },
                { "Game Boy Color", new List<CoreOption>
                    {
                        new("gambatte", "Gambatte", true),
                        new("mgba", "mGBA", true)
                    }
                },
                { "Nintendo DS", new List<CoreOption>
                    {
                        new("desmume", "DeSmuME", true),
                        new("melonds", "melonDS", true)
                    }
                },
                { "Nintendo 3DS", new List<CoreOption>
                    {
                        new("azahar", "Azahar", true)
                    }
                },
                { "Sega Genesis", new List<CoreOption>
                    {
                        new("genesis_plus_gx", "Genesis Plus GX", true),
                        new("picodrive", "PicoDrive", true)
                    }
                },
                { "Sega CD", new List<CoreOption>
                    {
                        new("genesis_plus_gx", "Genesis Plus GX", true),
                        new("picodrive", "PicoDrive", true)
                    }
                },
                { "Sega 32X", new List<CoreOption>
                    {
                        new("picodrive", "PicoDrive", true)
                    }
                },
                { "Master System", new List<CoreOption>
                    {
                        new("genesis_plus_gx", "Genesis Plus GX", true),
                        new("smsplus", "SMS Plus", true)
                    }
                },
                { "Game Gear", new List<CoreOption>
                    {
                        new("genesis_plus_gx", "Genesis Plus GX", true),
                        new("smsplus", "SMS Plus", true)
                    }
                },
                { "Sega Saturn", new List<CoreOption>
                    {
                        new("yabause", "Yabause", true)
                    }
                },
                { "Dreamcast", new List<CoreOption>
                    {
                        new("flycast", "Flycast", true)
                    }
                },
                { "Sega Dreamcast", new List<CoreOption>
                    {
                        new("flycast", "Flycast", true)
                    }
                },
                { "PSP", new List<CoreOption>
                    {
                        new("ppsspp", "PPSSPP", true)
                    }
                },
                { "3DO", new List<CoreOption>
                    {
                        new("opera", "Opera", true)
                    }
                },
                { "Atari 2600", new List<CoreOption>
                    {
                        new("stella2014", "Stella 2014", true)
                    }
                },
                { "Atari 5200", new List<CoreOption>
                    {
                        new("a5200", "Atari 5200", true)
                    }
                },
                { "Atari 7800", new List<CoreOption>
                    {
                        new("prosystem", "ProSystem", true)
                    }
                },
                { "Atari Lynx", new List<CoreOption>
                    {
                        new("handy", "Handy", true)
                    }
                },
                { "Atari Jaguar", new List<CoreOption>
                    {
                        new("virtualjaguar", "Virtual Jaguar", true)
                    }
                },
                { "DOS", new List<CoreOption>
                    {
                        new("dosbox_pure", "DOSBox Pure", true)
                    }
                },
                { "Commodore Amiga", new List<CoreOption>
                    {
                        new("puae", "PUAE", true)
                    }
                },
                { "Commodore 64", new List<CoreOption>
                    {
                        new("vice_x64", "VICE x64", true),
                        new("vice_x64sc", "VICE x64sc", true)
                    }
                },
                { "Virtual Boy", new List<CoreOption>
                    {
                        new("mednafen_vb", "Beetle VB", true)
                    }
                },
                { "PICO-8", new List<CoreOption>
                    {
                        new("pico8", "Lexaloffle HTML5", false)
                    }
                },
                { "PlayStation 2", new List<CoreOption>
                    {
                        new("play", "Play! (WASM)", true)
                    }
                },
                { "GameCube", new List<CoreOption>
                    {
                        new("dolphin", "Dolphin (GameCube WebGPU)", true)
                    }
                },
                { "Flash", new List<CoreOption>
                    {
                        new("ruffle", "Ruffle", false)
                    }
                }
            };

        /// <summary>
        /// Maps Jellyfin console tag names to EmulatorJS core identifiers.
        /// https://emulatorjs.org/docs4devs/cores
        /// </summary>
        protected static readonly Dictionary<string, string> CoreMap =
            new(StringComparer.OrdinalIgnoreCase)
            {
                { "NES",              "nestopia"      },
                { "SNES",             "snes9x"        },
                { "N64",              "mupen64plus_next" },
                { "Game Boy",         "gambatte"      },
                { "Game Boy Color",   "gambatte"      },
                { "Game Boy Advance", "mgba"          },
                { "Nintendo DS",      "desmume"       },
                { "Nintendo 3DS",     "azahar"        },
                { "Virtual Boy",      "beetle_vb"     },
                { "Master System",    "genesis_plus_gx" },
                { "Game Gear",        "genesis_plus_gx" },
                { "Sega Genesis",     "genesis_plus_gx" },
                { "Sega CD",          "genesis_plus_gx" },
                { "Sega 32X",         "picodrive"     },
                { "Sega Saturn",      "yabause"       },
                { "Dreamcast",        "flycast"       },
                { "Sega Dreamcast",   "flycast"       },
                { "PlayStation",      "pcsx_rearmed"  },
                { "PlayStation 2",    "play"          },
                { "PS2",              "play"          },
                { "GameCube",         "dolphin"       },
                { "GC",               "dolphin"       },
                { "PSP",              "ppsspp"        },
                { "3DO",              "opera"         },
                { "Atari 2600",       "stella2014"    },
                { "Atari 5200",       "a5200"         },
                { "Atari 7800",       "prosystem"     },
                { "Atari Lynx",       "handy"         },
                { "Atari Jaguar",     "virtualjaguar" },
                { "WonderSwan",       "mednafen_wswan"},
                { "TurboGrafx-16",    "mednafen_pce"  },
                { "PC-FX",            "mednafen_pcfx" },
                { "ColecoVision",       "gearcoleco"    },
                { "Magnavox Odyssey 2", "o2em"          },
                { "Fairchild Channel F", "freechaf"     },
                { "Intellivision",      "freeintv"      },
                { "Vectrex",            "vecx"          },
                { "Game & Watch",       "gw"            },
                { "NeoGeo Pocket",    "mednafen_ngp"  },
                { "Commodore 64",     "vice_x64"      },
                { "Commodore 128",    "vice_x128"     },
                { "Commodore Amiga",  "puae"          },
                { "Commodore PET",    "vice_xpet"     },
                { "Commodore Plus/4", "vice_xplus4"   },
                { "Commodore VIC-20", "vice_xvic"     },
                { "Commodore SuperCPU", "vice_xscpu64" },
                { "Philips CD-i",     "same_cdi"      },
                { "Neo Geo CD",       "neocd"         },
                { "WASM-4",           "wasm4"         },
                { "Arduboy",          "ardens"        },
                { "Tamagotchi",       "tamalibretro"  },
                { "Elektronika BK",   "bk"            },
                { "Macintosh II",     "minivmac"      },
                { "Wolfenstein 3D",   "ecwolf"        },
                { "Cave Story",       "nxengine"      },
                { "Doom",             "prboom"        },
                { "Quake",            "tyrquake"      },
                { "Quake II",         "vitaquake2"    },
                { "Rick Dangerous",   "xrick"         },
                { "Mr.Boom",          "mrboom"        },
                { "Jump 'n Bump",     "jumpnbump"     },
                { "Anarch",           "anarch"        },
                { "Craft",            "craft"         },
                { "Gong",             "gong"          },
                { "2048",             "2048"          },
                { "PC-88",            "quasi88"       },
                { "Thomson MO/TO",    "theodore"      },
                { "Sharp X1",         "x1"            },
                { "Palm OS",          "mu"            },
                { "TI-83",            "numero"        },
                { "Galaksija",        "galaksija"     },
                { "Philips P2000T",   "m2000"         },
                { "TIC-80",           "tic80"         },
                { "CHIP-8",           "jaxe"          },
                { "LowRes NX",        "lowresnx"      },
                { "MicroW8",          "uw8"           },
                { "VaporSpec",        "vaporspec"     },
                { "Uzebox",           "uzem"          },
                { "ChaiLove",         "chailove"      },
                { "Lutro",            "lutro"         },
                { "LÖVE",             "love"          },
                { "ScummVM",          "scummvm"       },
                { "Arcade",           "fbneo"         },
                { "MAME 2003",        "mame2003_plus" },
                { "DOS",              "dosbox_pure"   },
                { "PICO-8",           "pico8"         },
                { "Flash",            "ruffle"        },
                { "Adobe Flash",      "ruffle"        },
            };

        /// <summary>
        /// Maps ROM file extensions to core identifiers, used when an item carries
        /// no recognised console tag.
        /// https://emulatorjs.org/docs4devs/cores
        /// </summary>
        protected static readonly Dictionary<string, string> ExtensionCoreMap =
            new(StringComparer.OrdinalIgnoreCase)
            {
                // NES
                { "nes", "nestopia" }, { "fds", "nestopia" }, { "unf", "nestopia" }, { "unif", "nestopia" },
                // SNES
                { "smc", "snes9x" }, { "sfc", "snes9x" }, { "swc", "snes9x" }, { "fig", "snes9x" },
                // N64
                { "z64", "mupen64plus_next" }, { "n64", "mupen64plus_next" }, { "v64", "mupen64plus_next" },
                // Game Boy / Game Boy Color (both run on gambatte)
                { "gb", "gambatte" }, { "gbc", "gambatte" },
                // GBA
                { "gba", "mgba" },
                // Nintendo DS
                { "nds", "desmume" },
                // Nintendo 3DS
                { "3ds", "azahar" }, { "cci", "azahar" }, { "cia", "azahar" },
                // Virtual Boy
                { "vb", "beetle_vb" },
                // Sega
                { "sms", "genesis_plus_gx" },
                { "gg",  "genesis_plus_gx" },
                { "md",  "genesis_plus_gx" }, { "smd", "genesis_plus_gx" }, { "gen", "genesis_plus_gx" }, { "68k", "genesis_plus_gx" },
                { "32x", "picodrive" },
                // PlayStation
                { "pbp", "pcsx_rearmed" }, { "cue", "pcsx_rearmed" }, { "chd", "pcsx_rearmed" }, { "bin", "pcsx_rearmed" }, { "img", "pcsx_rearmed" }, { "iso", "pcsx_rearmed" },
                // PSP
                { "cso", "ppsspp" },
                // Atari
                { "a26", "stella2014" }, { "a52", "a5200" }, { "a78", "prosystem" }, { "lnx", "handy" }, { "jag", "virtualjaguar" }, { "j64", "virtualjaguar" },
                // Fairchild / Classic consoles
                { "chf", "freechaf" }, { "int", "freeintv" }, { "vec", "vecx" }, { "vboy", "beetle_vb" }, { "sgx", "mednafen_pce" }, { "sg", "genesis_plus_gx" },
                // Game & Watch
                { "mgw", "gw" },
                // Commodore
                { "d64", "vice_x64" }, { "t64", "vice_x64" }, { "crt", "vice_x64" }, { "prg", "vice_x64" }, { "g64", "vice_x64" }, { "d81", "vice_x128" },
                { "adf", "puae" }, { "lha", "puae" }, { "hsp", "puae" },
                // Retro computers & handhelds
                { "d88", "quasi88" }, { "t88", "quasi88" },
                { "fd", "theodore" }, { "k7", "theodore" }, { "sap", "theodore" },
                { "2d", "x1" }, { "2hd", "x1" },
                { "prc", "mu" }, { "pqa", "mu" },
                { "83p", "numero" }, { "8xp", "numero" },
                { "gtp", "galaksija" }, { "cas", "m2000" },
                // Fantasy consoles & engines
                { "tic", "tic80" }, { "ch8", "jaxe" }, { "nx", "lowresnx" }, { "uw8", "uw8" }, { "vaporspec", "vaporspec" }, { "uze", "uzem" },
                { "chai", "chailove" }, { "chailove", "chailove" }, { "lutro", "lutro" }, { "love", "love" }, { "scummvm", "scummvm" },
                // DOS
                { "exe", "dosbox_pure" }, { "com", "dosbox_pure" }, { "bat", "dosbox_pure" }, { "dos", "dosbox_pure" },
                // PICO-8
                { "p8", "pico8" },
                // PS2
                { "elf", "play" },
                // GameCube
                { "gcm", "dolphin" }, { "gcz", "dolphin" }, { "wia", "dolphin" }, { "dol", "dolphin" },
                // Nintendo 3DS
                { "3dsx", "azahar" }, { "cxi", "azahar" }, { "axf", "azahar" },
                // Flash
                { "swf", "ruffle" }, { "spl", "ruffle" },
                // Native Streamu manifests
                { "jstream", "streamu" },
            };

        /// <summary>
        /// Maps Jellyfin console tags to their libretro cheat database folder names.
        /// https://github.com/libretro/libretro-database/tree/master/cht
        /// </summary>
        protected static readonly Dictionary<string, string> CheatDbFolderMap =
            new(StringComparer.OrdinalIgnoreCase)
            {
                { "NES",              "Nintendo - Nintendo Entertainment System"       },
                { "SNES",             "Nintendo - Super Nintendo Entertainment System" },
                { "N64",              "Nintendo - Nintendo 64"                         },
                { "Game Boy",         "Nintendo - Game Boy"                            },
                { "Game Boy Color",   "Nintendo - Game Boy Color"                      },
                { "Game Boy Advance", "Nintendo - Game Boy Advance"                    },
                { "Nintendo DS",      "Nintendo - Nintendo DS"                         },
                { "Nintendo 3DS",     "Nintendo - Nintendo 3DS"                        },
                { "Virtual Boy",      "Nintendo - Virtual Boy"                         },
                { "Master System",    "Sega - Master System - Mark III"                },
                { "Game Gear",        "Sega - Game Gear"                               },
                { "Sega Genesis",     "Sega - Mega Drive - Genesis"                    },
                { "Sega CD",          "Sega - Mega-CD - Sega CD"                       },
                { "Sega 32X",         "Sega - 32X"                                     },
                { "PlayStation",      "Sony - PlayStation"                              },
                { "PSP",              "Sony - PlayStation Portable"                     },
                { "Atari 2600",       "Atari - 2600"                                   },
                { "Atari 7800",       "Atari - 7800"                                   },
                { "Atari Lynx",       "Atari - Lynx"                                   },
                { "TurboGrafx-16",    "NEC - PC Engine - TurboGrafx 16"               },
                { "ColecoVision",     "Coleco - ColecoVision"                          },
                { "NeoGeo Pocket",    "SNK - Neo Geo Pocket Color"                     },
                { "Arcade",           "FBNeo - Arcade Games"                           },
            };

        // Saves:    {DataPath}/jellyemu-saves/{userId}/slot{slot}/{itemId}.state
        // Slot/prefs: {DataPath}/jellyemu-saves/{userId}/active-slot.json
        // Full prefs: {DataPath}/jellyemu-saves/{userId}/prefs.json
        // Playtime:  {DataPath}/jellyemu-saves/{userId}/playtime.json

        private static readonly Regex SafeIdRegex = new Regex("^[a-zA-Z0-9_-]{1,64}$", RegexOptions.Compiled);

        [NonAction]
        public static bool IsValidId(string? id)
        {
            return !string.IsNullOrWhiteSpace(id) && SafeIdRegex.IsMatch(id);
        }

        /// <summary>
        /// True when the item is an accessible JellyEmu ROM (either "JellyEmu"-tagged or a valid ROM file/directory)
        /// that the user may see under their library access and parental settings.
        /// </summary>
        [NonAction]
        public static bool IsAccessibleRom(MediaBrowser.Controller.Entities.BaseItem? item, Jellyfin.Database.Implementations.Entities.User? user)
        {
            if (item == null || user == null)
                return false;

            if (item is MediaBrowser.Controller.Entities.CollectionFolder
                || item is MediaBrowser.Controller.Entities.UserView
                || item is MediaBrowser.Controller.Entities.Video
                || item is MediaBrowser.Controller.Entities.Audio.Audio)
            {
                return false;
            }

            if (!item.IsVisible(user))
                return false;

            if (item.Tags != null && item.Tags.Contains("JellyEmu", StringComparer.OrdinalIgnoreCase))
                return true;

            return !string.IsNullOrEmpty(item.Path)
                && (RomExtensions.IsRomPath(item.Path)
                    || RomExtensions.IsPico8Path(item.Path));
        }

        /// <summary>Returns the authenticated Jellyfin user id, or Guid.Empty.</summary>
        [NonAction]
        public static Guid GetAuthenticatedUserId(ClaimsPrincipal principal)
        {
            var raw = principal.FindFirstValue("Jellyfin-UserId") ?? principal.FindFirstValue(ClaimTypes.NameIdentifier);
            return Guid.TryParse(raw, out var id) ? id : Guid.Empty;
        }

        [NonAction]
        public static string SanitizeForLog(string? input)
        {
            if (string.IsNullOrEmpty(input)) return string.Empty;
            return input.Replace("\r", string.Empty).Replace("\n", string.Empty);
        }

        [NonAction]
        protected string GetSafeUserSavesDir(string userId)
        {
            if (!IsValidId(userId))
                throw new ArgumentException("Invalid user ID format.", nameof(userId));

            var safeUserId = userId.TrimStart('/', '\\');
            var baseDir = Path.GetFullPath(Path.Join(AppPaths.DataPath, "jellyemu-saves"));
            var userDir = Path.GetFullPath(Path.Join(baseDir, safeUserId));
            if (!userDir.StartsWith(baseDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new SecurityException("Path traversal detected in user ID.");

            if (!Directory.Exists(userDir) && Guid.TryParse(safeUserId, out var guid))
            {
                var nDir = Path.GetFullPath(Path.Join(baseDir, guid.ToString("N")));
                if (nDir.StartsWith(baseDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) && Directory.Exists(nDir))
                    return nDir;

                var dDir = Path.GetFullPath(Path.Join(baseDir, guid.ToString("D")));
                if (dDir.StartsWith(baseDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) && Directory.Exists(dDir))
                    return dDir;
            }

            return userDir;
        }

        [NonAction]
        protected string GetSafeSlotDir(string userId, int slot)
        {
            var userDir = GetSafeUserSavesDir(userId);
            var slotNum = Math.Max(1, slot);
            var safeSlotName = $"slot{slotNum}".TrimStart('/', '\\');
            var slotDir = Path.GetFullPath(Path.Join(userDir, safeSlotName));
            if (!slotDir.StartsWith(userDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new SecurityException("Path traversal detected in slot.");

            Directory.CreateDirectory(slotDir);
            return slotDir;
        }

        [NonAction]
        protected string GetSafeSaveFilePath(string userId, string itemId, int slot, string extension)
        {
            if (!IsValidId(itemId))
                throw new ArgumentException("Invalid item ID format.", nameof(itemId));

            var slotDir = GetSafeSlotDir(userId, slot);
            var cleanExt = extension.TrimStart('.', '/', '\\');
            var safeFileName = $"{itemId}.{cleanExt}".TrimStart('/', '\\');
            var filePath = Path.GetFullPath(Path.Join(slotDir, safeFileName));
            if (!filePath.StartsWith(slotDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new SecurityException("Path traversal detected in item ID.");

            return filePath;
        }

        protected string GetSavePath(string userId, string itemId, int slot)
        {
            return GetSafeSaveFilePath(userId, itemId, slot, "state");
        }

        protected string GetSramPath(string userId, string itemId, int slot)
        {
            return ResolveExistingSramPath(userId, itemId);
        }

        [NonAction]
        protected string GetSafeSramItemDir(string userId, string itemId, bool create = false)
        {
            if (!IsValidId(itemId))
                throw new ArgumentException("Invalid item ID format.", nameof(itemId));

            var userDir = GetSafeUserSavesDir(userId);
            var safeItemId = itemId.TrimStart('/', '\\');
            var itemDir = Path.GetFullPath(Path.Join(userDir, safeItemId));
            if (!itemDir.StartsWith(userDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new SecurityException("Path traversal detected in item ID.");

            if (create)
                Directory.CreateDirectory(itemDir);

            return itemDir;
        }

        [NonAction]
        protected string ResolveExistingSramPath(string userId, string itemId)
        {
            var itemDir = GetSafeSramItemDir(userId, itemId, create: false);
            if (Directory.Exists(itemDir))
            {
                var latest = Directory.EnumerateFiles(itemDir)
                    .Where(f => f.EndsWith(".sav", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".srm", StringComparison.OrdinalIgnoreCase))
                    .OrderByDescending(System.IO.File.GetLastWriteTimeUtc)
                    .ThenBy(f => f, StringComparer.OrdinalIgnoreCase)
                    .FirstOrDefault();
                if (!string.IsNullOrEmpty(latest))
                    return latest;
            }

            // Fallback to legacy slot1/{itemId}.sav if present
            var legacyPath = GetSafeSaveFilePath(userId, itemId, 1, "sav");
            if (System.IO.File.Exists(legacyPath))
                return legacyPath;

            return BuildSramFilePath(userId, itemId, createDir: false);
        }

        [NonAction]
        protected string BuildSramFilePath(string userId, string itemId, bool createDir = true)
        {
            var itemDir = GetSafeSramItemDir(userId, itemId, create: createDir);

            string romName = itemId;
            string gameName = itemId;
            string platform = "unknown";

            try
            {
                var item = LibraryManager.GetItemById(itemId);
                if (item != null)
                {
                    if (!string.IsNullOrWhiteSpace(item.Name))
                        gameName = item.Name;

                    var fileNoExt = !string.IsNullOrWhiteSpace(item.Path)
                        ? Path.GetFileNameWithoutExtension(item.Path)
                        : string.Empty;
                    romName = !string.IsNullOrWhiteSpace(fileNoExt) ? fileNoExt : gameName;

                    var resolvedPlatform = ResolvePlatformTag(item);
                    if (!string.IsNullOrWhiteSpace(resolvedPlatform) && !resolvedPlatform.Equals("Unknown", StringComparison.OrdinalIgnoreCase))
                        platform = resolvedPlatform;
                }
            }
            catch (Exception ex)
            {
                Logger.LogDebug(ex, "Failed to resolve item metadata for SRAM filename {ItemId}", SanitizeForLog(itemId));
            }

            var template = Plugin.Instance?.Configuration.SramFilenameTemplate;
            if (string.IsNullOrWhiteSpace(template))
                template = "{rom_name}";

            var platformShort = GetShortPlatformName(platform);
            var nowUtc = DateTime.UtcNow;
            var expanded = template
                .Replace("{rom_name}", romName, StringComparison.OrdinalIgnoreCase)
                .Replace("{game_name}", gameName, StringComparison.OrdinalIgnoreCase)
                .Replace("{item_id}", itemId, StringComparison.OrdinalIgnoreCase)
                .Replace("{user_id}", userId, StringComparison.OrdinalIgnoreCase)
                .Replace("{platform_short}", platformShort, StringComparison.OrdinalIgnoreCase)
                .Replace("{timestamp}", nowUtc.ToString("yyyyMMdd-HHmmss"), StringComparison.OrdinalIgnoreCase)
                .Replace("{date}", nowUtc.ToString("yyyy-MM-dd"), StringComparison.OrdinalIgnoreCase);

            var invalidChars = Path.GetInvalidFileNameChars();
            var sanitized = new string(expanded.Select(c => (invalidChars.Contains(c) || c == '/' || c == '\\') ? '_' : c).ToArray()).Trim().Trim('.');
            if (string.IsNullOrWhiteSpace(sanitized))
                sanitized = itemId;

            if (!sanitized.EndsWith(".sav", StringComparison.OrdinalIgnoreCase))
                sanitized += ".sav";

            var filePath = Path.GetFullPath(Path.Join(itemDir, sanitized));
            if (!filePath.StartsWith(itemDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new SecurityException("Path traversal detected in SRAM filename.");

            return filePath;
        }

        private static readonly Dictionary<string, string> PlatformShortMap =
            new(StringComparer.OrdinalIgnoreCase)
            {
                { "NES", "NES" },
                { "Nintendo Entertainment System", "NES" },
                { "SNES", "SNES" },
                { "Super Nintendo", "SNES" },
                { "Super Nintendo Entertainment System", "SNES" },
                { "N64", "N64" },
                { "Nintendo 64", "N64" },
                { "Game Boy", "GB" },
                { "Game Boy Color", "GBC" },
                { "Game Boy Advance", "GBA" },
                { "Nintendo DS", "NDS" },
                { "Nintendo 3DS", "3DS" },
                { "Virtual Boy", "VB" },
                { "Master System", "SMS" },
                { "Sega Master System", "SMS" },
                { "Game Gear", "GG" },
                { "Sega Game Gear", "GG" },
                { "Sega Genesis", "GEN" },
                { "Genesis", "GEN" },
                { "Mega Drive", "MD" },
                { "Sega CD", "SCD" },
                { "Sega 32X", "32X" },
                { "Sega Saturn", "SAT" },
                { "Dreamcast", "DC" },
                { "Sega Dreamcast", "DC" },
                { "PlayStation", "PS1" },
                { "PSX", "PSX" },
                { "PlayStation 2", "PS2" },
                { "PS2", "PS2" },
                { "PSP", "PSP" },
                { "PlayStation Portable", "PSP" },
                { "3DO", "3DO" },
                { "Atari 2600", "A2600" },
                { "Atari 5200", "A5200" },
                { "Atari 7800", "A7800" },
                { "Atari Lynx", "LYNX" },
                { "Atari Jaguar", "JAG" },
                { "WonderSwan", "WS" },
                { "TurboGrafx-16", "TG16" },
                { "PC Engine", "PCE" },
                { "PC-FX", "PCFX" },
                { "ColecoVision", "CV" },
                { "Magnavox Odyssey 2", "O2" },
                { "NeoGeo Pocket", "NGP" },
                { "Commodore 64", "C64" },
                { "Commodore 128", "C128" },
                { "Commodore Amiga", "AMIGA" },
                { "Amiga", "AMIGA" },
                { "Commodore PET", "PET" },
                { "Commodore Plus/4", "PLUS4" },
                { "Commodore VIC-20", "VIC20" },
                { "Arcade", "ARC" },
                { "MAME 2003", "MAME" },
                { "DOS", "DOS" },
                { "PICO-8", "PICO8" },
                { "Flash", "FLASH" },
                { "Adobe Flash", "FLASH" },
            };

        protected static string GetShortPlatformName(string platform)
        {
            if (string.IsNullOrWhiteSpace(platform)) return "Unknown";
            var trimmed = platform.Trim();
            return PlatformShortMap.TryGetValue(trimmed, out var shortName) ? shortName : trimmed;
        }

        protected string GetSaveScreenshotPath(string userId, string itemId, int slot)
        {
            return GetSafeSaveFilePath(userId, itemId, slot, "screenshot.json");
        }

        protected string GetPlaytimePath(string userId)
        {
            var dir = GetSafeUserSavesDir(userId);
            Directory.CreateDirectory(dir);
            var filePath = Path.GetFullPath(Path.Join(dir, "playtime.json"));
            if (!filePath.StartsWith(dir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new SecurityException("Path traversal detected in playtime path.");
            return filePath;
        }

        private static bool _dbInitialized = false;
        public class PlaytimeEntry
        {
            public string Id { get; set; } = string.Empty;
            public string UserId { get; set; } = string.Empty;
            public string ItemId { get; set; } = string.Empty;
            public long Seconds { get; set; }
            public DateTime? LastPlayedUtc { get; set; }
        }

        protected static readonly object PlaytimeDbLock = new object();

        protected string GetPlaytimeConnectionString()
        {
            var dbPath = Path.Combine(AppPaths.DataPath, "jellyemu-playtime.litedb");
            return $"Filename={dbPath};Connection=direct";
        }

        protected void EnsureDatabaseCreated()
        {
            if (_dbInitialized) return;
            lock (PlaytimeDbLock)
            {
                if (_dbInitialized) return;

                try
                {
                    using var db = new LiteDatabase(GetPlaytimeConnectionString());
                    var col = db.GetCollection<PlaytimeEntry>("Playtime");
                    col.EnsureIndex(x => x.UserId);
                    col.EnsureIndex(x => x.ItemId);

                    MigrateLegacyPlaytime(col);
                }
                catch (Exception ex)
                {
                    Logger.LogError(ex, "[JellyEmu] Failed to initialize LiteDB playtime database or migrate legacy playtime.");
                }

                _dbInitialized = true;
            }
        }

        private void MigrateLegacyPlaytime(ILiteCollection<PlaytimeEntry> col)
        {
            var legacyDbPath = Path.Combine(AppPaths.DataPath, "jellyemu-playtime.db");
            if (System.IO.File.Exists(legacyDbPath))
            {
                try
                {
                    int migratedCount = 0;
                    var readOk = LegacySqliteMigrator.TryReadTable(
                        legacyDbPath,
                        "SELECT UserId, ItemId, Seconds FROM Playtime",
                        reader =>
                        {
                            var userId = reader.IsDBNull(0) ? string.Empty : reader.GetString(0);
                            var itemId = reader.IsDBNull(1) ? string.Empty : reader.GetString(1);
                            var seconds = reader.IsDBNull(2) ? 0L : reader.GetInt64(2);
                            if (string.IsNullOrWhiteSpace(userId) || string.IsNullOrWhiteSpace(itemId)) return;

                            var id = $"{userId}|{itemId}";
                            var existing = col.FindById(id);
                            if (existing == null || existing.Seconds < seconds)
                            {
                                col.Upsert(new PlaytimeEntry
                                {
                                    Id = id,
                                    UserId = userId,
                                    ItemId = itemId,
                                    Seconds = seconds
                                });
                            }
                            migratedCount++;
                        },
                        Logger);

                    if (readOk)
                    {
                        var bakPath = legacyDbPath + ".bak";
                        if (System.IO.File.Exists(bakPath)) System.IO.File.Delete(bakPath);
                        System.IO.File.Move(legacyDbPath, bakPath);
                        Logger.LogInformation("[JellyEmu] Migrated {Count} playtime records from {DbPath} to LiteDB and renamed to .bak", migratedCount, legacyDbPath);
                    }
                }
                catch (Exception ex)
                {
                    Logger.LogWarning(ex, "[JellyEmu] Failed to migrate legacy playtime SQLite database {DbPath}", legacyDbPath);
                }
            }

            var savesDir = Path.Combine(AppPaths.DataPath, "jellyemu-saves");
            if (!Directory.Exists(savesDir)) return;

            var userDirs = Directory.GetDirectories(savesDir);
            foreach (var userDir in userDirs)
            {
                var userId = Path.GetFileName(userDir);
                if (!Guid.TryParse(userId, out _)) continue;

                var jsonPath = Path.Combine(userDir, "playtime.json");
                if (System.IO.File.Exists(jsonPath))
                {
                    try
                    {
                        var json = System.IO.File.ReadAllText(jsonPath);
                        using var doc = System.Text.Json.JsonDocument.Parse(json);

                        foreach (var prop in doc.RootElement.EnumerateObject())
                        {
                            var itemId = prop.Name;
                            var seconds = prop.Value.GetInt64();
                            var id = $"{userId}|{itemId}";
                            var existing = col.FindById(id);
                            col.Upsert(new PlaytimeEntry
                            {
                                Id = id,
                                UserId = userId,
                                ItemId = itemId,
                                Seconds = (existing?.Seconds ?? 0) + seconds
                            });
                        }

                        var migratedPath = Path.Combine(userDir, "playtime.json.migrated");
                        if (System.IO.File.Exists(migratedPath)) System.IO.File.Delete(migratedPath);
                        System.IO.File.Move(jsonPath, migratedPath);

                        Logger.LogInformation("[JellyEmu] Successfully migrated playtime.json to LiteDB for user {UserId}", userId);
                    }
                    catch (Exception ex)
                    {
                        Logger.LogWarning(ex, "[JellyEmu] Failed to migrate playtime.json for user {UserId}", userId);
                    }
                }
            }
        }

        protected long ReadPlaytimeSeconds(string userId, string itemId)
        {
            EnsureDatabaseCreated();
            try
            {
                lock (PlaytimeDbLock)
                {
                    using var db = new LiteDatabase(GetPlaytimeConnectionString());
                    var col = db.GetCollection<PlaytimeEntry>("Playtime");
                    var entry = col.FindById($"{userId}|{itemId}");
                    return entry?.Seconds ?? 0;
                }
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] Failed to read playtime from LiteDB for user {UserId}, itemId {ItemId}", userId, itemId);
                return 0;
            }
        }

        protected void AddPlaytimeSeconds(string userId, string itemId, long seconds)
        {
            if (seconds <= 0) return;
            EnsureDatabaseCreated();
            try
            {
                lock (PlaytimeDbLock)
                {
                    using var db = new LiteDatabase(GetPlaytimeConnectionString());
                    var col = db.GetCollection<PlaytimeEntry>("Playtime");
                    var id = $"{userId}|{itemId}";
                    var existing = col.FindById(id);
                    col.Upsert(new PlaytimeEntry
                    {
                        Id = id,
                        UserId = userId,
                        ItemId = itemId,
                        Seconds = (existing?.Seconds ?? 0) + seconds,
                        LastPlayedUtc = DateTime.UtcNow
                    });
                }
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] Failed to save/update playtime in LiteDB for user {UserId}, itemId {ItemId}", userId, itemId);
            }
        }



        protected static bool IsThreadedCore(string core)
        {
            var lower = (core ?? string.Empty).ToLowerInvariant();
            if (lower == "pico8") return false;
            return true;
        }

        protected static string MapLegacyCore(string? core)
        {
            var lower = (core ?? string.Empty).ToLowerInvariant();
            return lower switch
            {
                "psx" => "pcsx_rearmed",
                "snes" => "snes9x",
                "nes" => "nestopia",
                "n64" => "mupen64plus_next",
                "gba" => "mgba",
                "gb" => "gambatte",
                "gbc" => "gambatte",
                "nds" => "desmume",
                "segamd" => "genesis_plus_gx",
                "segacd" => "genesis_plus_gx",
                "sega32x" => "picodrive",
                "segams" => "genesis_plus_gx",
                "segagg" => "genesis_plus_gx",
                "segasaturn" => "yabause",
                "dc" or "dreamcast" or "segadreamcast" => "flycast",
                "psp" => "ppsspp",
                "3do" => "opera",
                "atari2600" => "stella2014",
                "atari7800" => "prosystem",
                "lynx" => "handy",
                "jaguar" => "virtualjaguar",
                "dos" => "dosbox_pure",
                "amiga" => "puae",
                "c64" => "vice_x64",
                "arcade" => "fbneo",
                "vb" => "beetle_vb",
                "mednafen_psx" => "mednafen_psx_hw",
                "3ds" or "citra" or "citra_canary" => "azahar",
                "ps2" or "playstation2" or "playstation 2" or "play" => "play",
                _ => !string.IsNullOrEmpty(core) && Regex.IsMatch(core, @"^[a-zA-Z0-9_!-]+$") ? core : string.Empty
            };
        }

        protected static string ResolvePlatformTag(MediaBrowser.Controller.Entities.BaseItem item)
        {
            var resolver = new PlatformResolver(null!);

            if (item.Tags != null)
            {
                foreach (var tag in item.Tags)
                {
                    if (PlatformCoreRegistry.ContainsKey(tag))
                        return tag;

                    if (PlatformResolver.Aliases.TryGetValue(tag, out var canonical) && PlatformCoreRegistry.ContainsKey(canonical))
                        return canonical;

                    if (CoreMap.TryGetValue(tag, out _))
                    {
                        var resolvedFromTag = resolver.ResolvePlatform(item.Path ?? string.Empty, tag);
                        if (!string.IsNullOrEmpty(resolvedFromTag) && resolvedFromTag != "Unknown")
                            return resolvedFromTag;
                    }
                }
            }

            if (!string.IsNullOrEmpty(item.Path))
            {
                var platform = resolver.ResolvePlatform(item.Path, item.Name);
                if (!string.IsNullOrEmpty(platform) && platform != "Unknown")
                    return platform;
            }

            return "Unknown";
        }

        protected static List<CoreOption> GetAvailableCoresForPlatform(string platformTag)
        {
            if (PlatformCoreRegistry.TryGetValue(platformTag, out var list))
                return list;

            if (CoreMap.TryGetValue(platformTag, out var defaultCore))
            {
                return new List<CoreOption> { new(defaultCore, $"{platformTag} Default", IsThreadedCore(defaultCore)) };
            }

            return new List<CoreOption> { new("nes", "NES Default", false) };
        }

        protected static List<CoreOption> GetAvailableCoresForItem(MediaBrowser.Controller.Entities.BaseItem item)
        {
            var platformTag = ResolvePlatformTag(item);
            var list = GetAvailableCoresForPlatform(platformTag);
            var defaultCore = ResolveCoreDefault(item);

            if (list.Count <= 1 && !string.IsNullOrEmpty(defaultCore))
            {
                foreach (var entry in PlatformCoreRegistry.Values)
                {
                    if (entry.Any(c => string.Equals(c.Id, defaultCore, StringComparison.OrdinalIgnoreCase)))
                    {
                        return entry;
                    }
                }
            }

            if (!string.IsNullOrEmpty(defaultCore) &&
                !list.Any(c => string.Equals(c.Id, defaultCore, StringComparison.OrdinalIgnoreCase)))
            {
                var updatedList = new List<CoreOption>(list)
                {
                    new(defaultCore, $"{defaultCore} (Default)", IsThreadedCore(defaultCore))
                };
                return updatedList;
            }

            return list;
        }

        protected static Dictionary<string, string> ParseCoreDictionary(string? json)
        {
            if (string.IsNullOrWhiteSpace(json))
                return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            try
            {
                var dict = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, string>>(json);
                return dict != null
                    ? new Dictionary<string, string>(dict, StringComparer.OrdinalIgnoreCase)
                    : new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            }
            catch
            {
                return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            }
        }

        protected string ResolveCore(MediaBrowser.Controller.Entities.BaseItem item, string? userId = null, string? queryCoreOverride = null)
        {
            if (!string.IsNullOrWhiteSpace(queryCoreOverride))
                return MapLegacyCore(queryCoreOverride);

            if (!string.IsNullOrWhiteSpace(userId))
            {
                var platformTag = ResolvePlatformTag(item);
                var prefs = PreferenceService.GetEffectivePreferencesAsync(userId, platformTag).GetAwaiter().GetResult();
                if (!string.IsNullOrWhiteSpace(prefs.Core))
                    return MapLegacyCore(prefs.Core);
            }

            return ResolveCoreDefault(item);
        }

        /// <summary>
        /// Resolves the default core for an item from its console tag, file extension,
        /// then resolved platform.
        /// Returns <see cref="string.Empty"/> when the platform cannot be determined —
        /// callers must treat that as a failure rather than guessing a core.
        /// </summary>
        protected static string ResolveCoreDefault(MediaBrowser.Controller.Entities.BaseItem item)
        {
            if (item.Tags != null)
            {
                foreach (var tag in item.Tags)
                    if (CoreMap.TryGetValue(tag, out var core))
                        return MapLegacyCore(core);
            }

            if (!string.IsNullOrEmpty(item.Path))
            {
                if (item.Path.EndsWith(".p8.png", StringComparison.OrdinalIgnoreCase))
                    return "pico8";

                if (Directory.Exists(item.Path) &&
                    Directory.EnumerateFiles(item.Path, "*.jstream", SearchOption.TopDirectoryOnly).Any())
                {
                    return "streamu";
                }

                var ext = Path.GetExtension(item.Path).TrimStart('.');
                if (ExtensionCoreMap.TryGetValue(ext, out var extCore))
                    return MapLegacyCore(extCore);
            }

            var platformTag = ResolvePlatformTag(item);
            if (CoreMap.TryGetValue(platformTag, out var fallbackCore))
                return MapLegacyCore(fallbackCore);

            return string.Empty;
        }

        protected static string ResolveCore(MediaBrowser.Controller.Entities.BaseItem item)
        {
            return ResolveCoreDefault(item);
        }

        protected static CoreInfo ResolveCoreInfo(MediaBrowser.Controller.Entities.BaseItem item)
        {
            var core = ResolveCoreDefault(item);
            var needsThreads = IsThreadedCore(core);
            var launcher = core switch
            {
                "pico8" => "pico8",
                "play"  => "play",
                _       => "ejs"
            };
            return new CoreInfo(core, needsThreads, launcher);
        }

        protected CoreInfo ResolveCoreInfo(MediaBrowser.Controller.Entities.BaseItem item, string? userId = null, string? queryCoreOverride = null)
        {
            var core = ResolveCore(item, userId, queryCoreOverride);
            var needsThreads = IsThreadedCore(core);
            var launcher = core switch
            {
                "pico8" => "pico8",
                "play"  => "play",
                _       => "ejs"
            };
            return new CoreInfo(core, needsThreads, launcher);
        }

        protected static string RommInstanceUrl =>
            (Plugin.Instance?.Configuration.RommInstanceUrl ?? string.Empty).TrimEnd('/');

        protected static bool RommEnabled =>
            Plugin.Instance?.Configuration.RommEnabled == true;

        protected HttpClient GetRommClient()
        {
            var client = HttpClientFactory.CreateClient();
            client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);
            var cfg = Plugin.Instance?.Configuration;
            if (cfg == null) return client;

            var username = cfg.RommUsername;
            var password = Plugin.UnprotectConfigSecret(cfg.RommPassword, nameof(PluginConfiguration.RommPassword));
            if (!string.IsNullOrEmpty(username) && !string.IsNullOrEmpty(password))
            {
                var creds = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes($"{username}:{password}"));
                client.DefaultRequestHeaders.Add("Authorization", $"Basic {creds}");
            }
            return client;
        }

        protected string? GetRommIdForItem(string itemId)
        {
            try
            {
                var item = LibraryManager.GetItemById(itemId);
                return item?.GetProviderId("Romm");
            }
            catch { return null; }
        }

        protected string GetFileHash(string path)
        {
            return RomExtensions.GetFileHash(path);
        }
    }
}
