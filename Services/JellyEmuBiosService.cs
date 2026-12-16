using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Logging;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json.Serialization;

namespace JellyEmu.Services
{
    public class BiosInfo
    {
        [JsonPropertyName("relativePath")]
        public string RelativePath { get; set; } = string.Empty;

        [JsonPropertyName("fileName")]
        public string FileName { get; set; } = string.Empty;

        [JsonPropertyName("systemOrCore")]
        public string SystemOrCore { get; set; } = string.Empty;

        [JsonPropertyName("systemDescription")]
        public string SystemDescription { get; set; } = string.Empty;

        [JsonPropertyName("sizeBytes")]
        public long SizeBytes { get; set; }

        [JsonPropertyName("md5")]
        public string Md5 { get; set; } = string.Empty;

        [JsonPropertyName("sha1")]
        public string Sha1 { get; set; } = string.Empty;

        [JsonPropertyName("status")]
        public string Status { get; set; } = "Unrecognized"; // "Verified", "Mismatch", "Unrecognized"

        [JsonPropertyName("isActive")]
        public bool IsActive { get; set; }

        [JsonPropertyName("expectedMd5")]
        public string? ExpectedMd5 { get; set; }

        [JsonPropertyName("expectedSha1")]
        public string? ExpectedSha1 { get; set; }

        public BiosInfo() { }

        public BiosInfo(string relativePath, string fileName, string systemOrCore, long sizeBytes)
        {
            RelativePath = relativePath;
            FileName = fileName;
            SystemOrCore = systemOrCore;
            SizeBytes = sizeBytes;
        }
    }

    public class JellyEmuBiosService
    {
        private readonly IApplicationPaths _appPaths;
        private readonly ILogger<JellyEmuBiosService> _logger;

        public JellyEmuBiosService(IApplicationPaths appPaths, ILogger<JellyEmuBiosService> logger)
        {
            _appPaths = appPaths;
            _logger = logger;
            EnsureBiosDirectory();
        }

        public string GetBiosDirectory()
        {
            var customPath = Plugin.Instance?.Configuration.BiosPath;
            if (!string.IsNullOrWhiteSpace(customPath))
            {
                return customPath;
            }
            return Path.Combine(_appPaths.DataPath, "jellyemu-bios");
        }

        public void EnsureBiosDirectory()
        {
            try
            {
                var dir = GetBiosDirectory();
                if (!Directory.Exists(dir))
                {
                    Directory.CreateDirectory(dir);
                    _logger.LogInformation("[JellyEmu] Created BIOS folder at {Path}", dir);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "[JellyEmu] Failed to create BIOS folder.");
            }
        }

        public static (string md5, string sha1) ComputeFileHashes(string filePath)
        {
            try
            {
                using var fileStream = File.OpenRead(filePath);
                using var md5 = MD5.Create();
                using var sha1 = SHA1.Create();

                var md5Hash = BitConverter.ToString(md5.ComputeHash(fileStream)).Replace("-", "").ToLowerInvariant();
                fileStream.Position = 0;
                var sha1Hash = BitConverter.ToString(sha1.ComputeHash(fileStream)).Replace("-", "").ToLowerInvariant();
                return (md5Hash, sha1Hash);
            }
            catch
            {
                return (string.Empty, string.Empty);
            }
        }

        private readonly Dictionary<string, List<string>> _fallbackActiveBios = new(StringComparer.OrdinalIgnoreCase);

        public Dictionary<string, List<string>> GetActiveBiosMap()
        {
            if (Plugin.Instance?.Configuration.ActiveBiosLists != null)
            {
                return Plugin.Instance.Configuration.ActiveBiosLists;
            }
            return _fallbackActiveBios;
        }

        public List<BiosInfo> ListInstalledBios()
        {
            var list = new List<BiosInfo>();
            var root = GetBiosDirectory();
            if (!Directory.Exists(root)) return list;

            var activeAssignments = GetActiveBiosMap();
            var db = LibretroSystemDatabase.Instance;

            var allFiles = Directory.GetFiles(root, "*.*", SearchOption.AllDirectories)
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase);

            foreach (var file in allFiles)
            {
                var rel = Path.GetRelativePath(root, file).Replace('\\', '/');
                var fileName = Path.GetFileName(file);
                var fi = new FileInfo(file);

                var (md5, sha1) = ComputeFileHashes(file);
                var validation = db.ValidateBios(fileName, md5, sha1, fi.Length);

                string sys = validation.SystemOrPlatform;
                string desc = validation.SystemDescription;
                string status = validation.Status.ToString();

                if (validation.Status == BiosValidationStatus.Unrecognized)
                {
                    var guessed = GuessSystem(rel);
                    if (guessed != "General" && guessed != "Unknown")
                    {
                        sys = guessed;
                        desc = guessed;
                    }
                }

                bool isActive = false;
                if (activeAssignments != null && !string.IsNullOrEmpty(sys))
                {
                    if (activeAssignments.TryGetValue(sys, out var activeList) &&
                        activeList.Contains(rel, StringComparer.OrdinalIgnoreCase))
                    {
                        isActive = true;
                    }
                }

                list.Add(new BiosInfo
                {
                    RelativePath = rel,
                    FileName = fileName,
                    SystemOrCore = sys,
                    SystemDescription = desc,
                    SizeBytes = fi.Length,
                    Md5 = md5,
                    Sha1 = sha1,
                    Status = status,
                    IsActive = isActive,
                    ExpectedMd5 = validation.ExpectedMd5,
                    ExpectedSha1 = validation.ExpectedSha1
                });
            }

            // Ensure unconfigured systems with BIOS files have a default active selection;
            // respect systems where the user explicitly configured (including disabling all -> empty list).
            var grouped = list.Where(b => !string.IsNullOrEmpty(b.SystemOrCore) && b.SystemOrCore != "Unknown")
                              .GroupBy(b => b.SystemOrCore, StringComparer.OrdinalIgnoreCase);

            foreach (var group in grouped)
            {
                if (activeAssignments != null && activeAssignments.ContainsKey(group.Key))
                {
                    continue;
                }

                if (!group.Any(b => b.IsActive))
                {
                    // Prioritize first Verified BIOS file, otherwise first in group
                    var defaultActive = group.FirstOrDefault(b => b.Status == "Verified") ?? group.First();
                    defaultActive.IsActive = true;
                }
            }

            return list;
        }

        public string? ResolveBiosRelativePath(string platformTag, string core)
        {
            return ResolveBiosRelativePaths(platformTag, core).FirstOrDefault();
        }

        public List<string> ResolveBiosRelativePaths(string platformTag, string core)
        {
            var results = new List<string>();
            var root = GetBiosDirectory();
            if (!Directory.Exists(root)) return results;

            var installed = ListInstalledBios();

            var candidateKeys = ExpandCandidateKeys(platformTag, core);

            // Explicit ActiveBios configuration match (supports multiple active BIOS files and explicit disable via empty list)
            var activeAssignments = GetActiveBiosMap();
            if (activeAssignments != null && activeAssignments.Count > 0)
            {
                foreach (var k in candidateKeys)
                {
                    if (activeAssignments.TryGetValue(k, out var assignedList))
                    {
                        foreach (var assignedRel in assignedList)
                        {
                            if (string.IsNullOrWhiteSpace(assignedRel)) continue;
                            var normalized = assignedRel.Replace('\\', '/');
                            var fullAssigned = Path.Combine(root, normalized.Replace('/', Path.DirectorySeparatorChar));
                            if (File.Exists(fullAssigned) && !results.Contains(normalized, StringComparer.OrdinalIgnoreCase))
                            {
                                results.Add(normalized);
                            }
                        }
                        return results;
                    }
                }
            }

            // Active files from installed list for this system
            foreach (var k in candidateKeys)
            {
                foreach (var activeForSys in installed.Where(b =>
                    string.Equals(b.SystemOrCore, k, StringComparison.OrdinalIgnoreCase) && b.IsActive))
                {
                    if (!results.Contains(activeForSys.RelativePath, StringComparer.OrdinalIgnoreCase))
                    {
                        results.Add(activeForSys.RelativePath);
                    }
                }
                if (results.Count > 0) return results;
            }

            // First verified BIOS for this system
            foreach (var k in candidateKeys)
            {
                var verifiedForSys = installed.FirstOrDefault(b =>
                    string.Equals(b.SystemOrCore, k, StringComparison.OrdinalIgnoreCase) && b.Status == "Verified");
                if (verifiedForSys != null)
                {
                    results.Add(verifiedForSys.RelativePath);
                    return results;
                }
            }

            // Any BIOS matching the system
            foreach (var k in candidateKeys)
            {
                var anyForSys = installed.FirstOrDefault(b =>
                    string.Equals(b.SystemOrCore, k, StringComparison.OrdinalIgnoreCase));
                if (anyForSys != null)
                {
                    results.Add(anyForSys.RelativePath);
                    return results;
                }
            }

            // Check subdirectories directly (e.g. root/GBA/*)
            foreach (var sub in candidateKeys)
            {
                var subDir = Path.Combine(root, sub);
                if (Directory.Exists(subDir))
                {
                    var files = Directory.GetFiles(subDir);
                    if (files.Length > 0)
                    {
                        results.Add(Path.GetRelativePath(root, files[0]).Replace('\\', '/'));
                        return results;
                    }
                }
            }

            // Name candidates in root
            var nameCandidates = candidateKeys
                .SelectMany(k => new[] { $"{k}.bin", $"{k}.rom", $"{k}.zip" })
                .Distinct(StringComparer.OrdinalIgnoreCase);

            foreach (var fn in nameCandidates)
            {
                var p = Path.Combine(root, fn);
                if (File.Exists(p))
                {
                    results.Add(fn);
                    return results;
                }
            }

            return results;
        }

        public List<string> SetBiosEnabled(string systemOrPlatform, string relativePath, bool enabled)
        {
            if (string.IsNullOrWhiteSpace(systemOrPlatform)) return new List<string>();

            var normalizedRel = relativePath?.Replace('\\', '/') ?? string.Empty;

            List<string> SeedDefaultsIfMissing()
            {
                return ListInstalledBios()
                    .Where(b => string.Equals(b.SystemOrCore, systemOrPlatform, StringComparison.OrdinalIgnoreCase) && b.IsActive)
                    .Select(b => b.RelativePath)
                    .ToList();
            }

            static List<string> UpdateMap(Dictionary<string, List<string>> map, string sys, string rel, bool enable, Func<List<string>> seedDefaults)
            {
                List<string> list;
                if (!map.TryGetValue(sys, out var existing) || existing == null)
                {
                    list = seedDefaults();
                }
                else
                {
                    list = new List<string>(existing);
                }

                if (!string.IsNullOrWhiteSpace(rel))
                {
                    list.RemoveAll(p => string.Equals(p, rel, StringComparison.OrdinalIgnoreCase));
                    if (enable)
                    {
                        list.Add(rel);
                    }
                }

                map[sys] = list;
                return new List<string>(list);
            }

            List<string> updated;
            if (Plugin.Instance != null)
            {
                var cfg = Plugin.Instance.Configuration;
                var active = cfg.ActiveBiosLists ?? new(StringComparer.OrdinalIgnoreCase);
                updated = UpdateMap(active, systemOrPlatform, normalizedRel, enabled, SeedDefaultsIfMissing);
                cfg.ActiveBiosLists = active;
                try { Plugin.Instance.SaveConfiguration(); } catch { }
            }
            else
            {
                updated = UpdateMap(_fallbackActiveBios, systemOrPlatform, normalizedRel, enabled, SeedDefaultsIfMissing);
            }

            return updated;
        }

        public void SetActiveBios(string systemOrPlatform, string relativePath)
        {
            if (string.IsNullOrWhiteSpace(systemOrPlatform)) return;

            var normalizedRel = relativePath?.Replace('\\', '/') ?? string.Empty;

            void ApplySingle(Dictionary<string, List<string>> map)
            {
                if (string.IsNullOrWhiteSpace(normalizedRel))
                {
                    map[systemOrPlatform] = new List<string>();
                }
                else
                {
                    map[systemOrPlatform] = new List<string> { normalizedRel };
                }
            }

            if (Plugin.Instance != null)
            {
                var cfg = Plugin.Instance.Configuration;
                var active = cfg.ActiveBiosLists ?? new(StringComparer.OrdinalIgnoreCase);
                ApplySingle(active);
                cfg.ActiveBiosLists = active;
                try { Plugin.Instance.SaveConfiguration(); } catch { }
            }
            else
            {
                ApplySingle(_fallbackActiveBios);
            }
        }

        private static readonly string[][] PlatformAliasGroups =
        {
            new[] { "PlayStation", "PS1", "PSX", "pcsx_rearmed", "mednafen_psx_hw" },
            new[] { "PlayStation 2", "PS2", "play" },
            new[] { "PlayStation Portable", "PSP", "ppsspp" },
            new[] { "Game Boy Advance", "GBA", "mgba", "vba_next" },
            new[] { "Game Boy Color", "GBC", "gambatte" },
            new[] { "Game Boy", "GB", "gambatte", "gearboy" },
            new[] { "Nintendo DS", "NDS", "melonds", "desmume" },
            new[] { "Nintendo 3DS", "3DS", "azahar" },
            new[] { "Nintendo 64", "N64", "mupen64plus_next", "parallel_n64" },
            new[] { "Dreamcast", "DC", "flycast" },
            new[] { "Sega CD", "SegaCD", "Mega-CD", "genesis_plus_gx", "picodrive" },
            new[] { "Sega Saturn", "Saturn", "yabause" },
            new[] { "Sega Genesis", "SegaMD", "Genesis", "Mega Drive" },
            new[] { "Sega Master System", "Master System", "SMS", "smsplus", "gearsystem" },
            new[] { "Sega - Game Gear", "Game Gear", "GG" },
            new[] { "NES", "FDS", "fceumm", "nestopia" },
            new[] { "PC Engine / TurboGrafx-16", "PC Engine", "PCE", "TurboGrafx-16", "TurboGrafx", "mednafen_pce_fast" },
            new[] { "PC-FX", "PCFX", "mednafen_pcfx" },
            new[] { "Neo Geo", "NeoGeo", "Arcade", "fbneo", "mame2003_plus" },
            new[] { "Neo Geo CD", "NeoGeo CD", "NeoCD", "neocd" },
            new[] { "Amiga", "Commodore Amiga", "puae" },
            new[] { "Commodore 64", "C64", "vice_x64sc" },
            new[] { "Atari 2600", "2600", "stella2014" },
            new[] { "Atari 5200", "5200", "a5200" },
            new[] { "Atari 7800", "7800", "prosystem" },
            new[] { "Atari Lynx", "Lynx", "handy" },
            new[] { "ColecoVision", "Coleco", "gearcoleco" },
            new[] { "Intellivision", "freeintv" },
            new[] { "Magnavox Odyssey 2", "Odyssey2", "Odyssey 2", "o2em" },
            new[] { "Fairchild Channel F", "Channel F", "freechaf" },
            new[] { "3DO", "opera" },
            new[] { "DOS", "MS-DOS", "dosbox_pure" },
            new[] { "Philips - CD-i", "Philips CD-i", "CD-i", "CDI", "same_cdi" },
            new[] { "Sharp - X1", "Sharp X1", "X1", "x1" },
            new[] { "PC-8801", "PC-88", "PC88", "quasi88" },
            new[] { "Palm OS", "PalmOS", "mu" },
            new[] { "Texas Instruments TI-83", "TI-83", "TI83", "numero" },
            new[] { "Elektronika - BK-0010/BK-0011(M)", "BK-0010", "BK", "bk" },
            new[] { "Galaksija", "galaksija" },
            new[] { "ScummVM", "scummvm" }
        };

        private static List<string> ExpandCandidateKeys(string platformTag, string core)
        {
            var keys = new List<string>();
            void AddIfUnique(string? val)
            {
                if (!string.IsNullOrWhiteSpace(val) && !keys.Contains(val, StringComparer.OrdinalIgnoreCase))
                {
                    keys.Add(val);
                }
            }

            AddIfUnique(platformTag);
            AddIfUnique(core);

            foreach (var group in PlatformAliasGroups)
            {
                if ((!string.IsNullOrWhiteSpace(platformTag) && group.Contains(platformTag, StringComparer.OrdinalIgnoreCase)) ||
                    (!string.IsNullOrWhiteSpace(core) && group.Contains(core, StringComparer.OrdinalIgnoreCase)))
                {
                    foreach (var alias in group)
                    {
                        AddIfUnique(alias);
                    }
                }
            }

            return keys;
        }

        private static string GuessSystem(string relPath)
        {
            var fn = Path.GetFileName(relPath).ToLowerInvariant();
            var dir = Path.GetDirectoryName(relPath)?.ToLowerInvariant() ?? "";

            if (dir.Contains("ps1") || dir.Contains("playstation") || fn.Contains("scph") || fn.Contains("psx")) return "PlayStation";
            if (dir.Contains("gba") || fn.Contains("gba")) return "Game Boy Advance";
            if (dir.Contains("nds") || fn.Contains("nds") || fn.Contains("arm7") || fn.Contains("arm9")) return "Nintendo DS";
            if (fn.Contains("disksys") || fn.Contains("fds")) return "NES";
            if (dir.Contains("segacd") || fn.Contains("segacd") || fn.Contains("bios_cd")) return "Sega CD";
            if (dir.Contains("saturn") || fn.Contains("saturn")) return "Sega Saturn";
            if (dir.Contains("dreamcast") || fn.Contains("dc_")) return "Dreamcast";
            if (fn.Contains("neogeo")) return "Neo Geo";
            if (dir.Contains("3ds") || fn.Contains("boot.firm")) return "Nintendo 3DS";
            return "General";
        }
    }
}
