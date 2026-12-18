using Jellyfin.Data.Enums;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Resolvers;

namespace JellyEmu
{
    /// <summary>
    /// Tells Jellyfin how to identify ROM files and folders in the library scanner.
    /// </summary>
    public class RomResolver : IItemResolver
    {
        private static readonly HashSet<CollectionType> ExcludedLibraryTypes = new()
        {
            CollectionType.music,
            CollectionType.movies,
            CollectionType.tvshows,
            CollectionType.musicvideos,
            CollectionType.homevideos,
            CollectionType.photos,
            CollectionType.livetv,
            CollectionType.playlists,
            CollectionType.boxsets,
            CollectionType.trailers
        };

        private readonly PlatformResolver _platformResolver;
        private readonly Func<bool> _excludeUnsupportedPlatforms;

        public RomResolver(PlatformResolver platformResolver)
            : this(platformResolver, () => Plugin.Instance?.Configuration.ExcludeUnsupportedPlatforms ?? false)
        {
        }

        internal RomResolver(PlatformResolver platformResolver, Func<bool> excludeUnsupportedPlatforms)
        {
            _platformResolver = platformResolver;
            _excludeUnsupportedPlatforms = excludeUnsupportedPlatforms;
        }

        public ResolverPriority Priority => ResolverPriority.First;

        private static CollectionType? GetLibraryCollectionType(Folder? folder)
        {
            var current = folder;
            while (current != null)
            {
                if (current is CollectionFolder colFolder && colFolder.CollectionType.HasValue)
                {
                    return colFolder.CollectionType.Value;
                }
                current = current.GetParent() as Folder;
            }
            return null;
        }

        public BaseItem? ResolvePath(ItemResolveArgs args)
        {
            // Do not resolve ROMs inside non-gaming / non-book libraries (Music, Movies, TV, etc.)
            if (args.Parent != null)
            {
                var libraryType = GetLibraryCollectionType(args.Parent);
                if (libraryType.HasValue && ExcludedLibraryTypes.Contains(libraryType.Value))
                {
                    return null;
                }
            }

            if (args.IsDirectory)
            {
                try
                {
                    var cueFiles = Directory.GetFiles(args.Path, "*.cue");
                    if (cueFiles.Length == 1 && CueParser.HasResolvedBin(cueFiles[0]))
                    {
                        var cuePath     = cueFiles[0];
                        var binPath     = CueParser.GetFirstBinPath(cueFiles[0]);
                        var consoleTag  = _platformResolver.Resolve(cuePath);
                        if (_excludeUnsupportedPlatforms() && PlatformResolver.IsUnsupportedPlatform(consoleTag))
                            return null;
                        var regionTag   = PlatformResolver.ResolveRegions(cuePath).FirstOrDefault();
                        
                        var displayName = PlatformResolver.CleanDisplayName(
                            Path.GetFileName(args.Path));

                        var tags = new List<string> { "JellyEmu", consoleTag };
                        if (!string.IsNullOrEmpty(regionTag)) tags.Add(regionTag);

                        var parentFolder = Path.GetFileName(Path.GetDirectoryName(args.Path));
                        var seriesName   = (!string.IsNullOrEmpty(parentFolder) &&
                                            !PlatformResolver.Aliases.ContainsKey(parentFolder) &&
                                            !PlatformResolver.LibraryOnlyAliases.ContainsKey(parentFolder))
                                           ? parentFolder
                                           : null;

                        return new Book
                        {
                            Name            = RomExtensions.CleanName(displayName),
                            Path            = binPath,
                            IsInMixedFolder = false,
                            SeriesName      = seriesName,
                            Tags            = tags.ToArray()
                        };
                    }

                    var trimmedPath = args.Path.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                    var dirName = Path.GetFileName(trimmedPath);
                    if (!string.IsNullOrEmpty(dirName) && !PlatformResolver.Aliases.ContainsKey(dirName) && !PlatformResolver.LibraryOnlyAliases.ContainsKey(dirName))
                    {
                        var consoleTag = _platformResolver.Resolve(trimmedPath);
                        var isStream = RomExtensions.IsStreamManifestPath(args.Path);
                        if (_excludeUnsupportedPlatforms() && !isStream && PlatformResolver.IsUnsupportedPlatform(consoleTag))
                            return null;
                        if (consoleTag != "Unknown" && RomExtensions.DirectoryContainsRomFiles(args.Path))
                        {
                            var regionTag = PlatformResolver.ResolveRegions(trimmedPath).FirstOrDefault();
                            var displayName = PlatformResolver.CleanDisplayName(dirName);

                            var tags = new List<string> { "JellyEmu", consoleTag };
                            if (!string.IsNullOrEmpty(regionTag)) tags.Add(regionTag);
                            if (isStream) tags.Add("Stream");

                            var parentFolder = Path.GetFileName(Path.GetDirectoryName(trimmedPath));
                            var seriesName = (!string.IsNullOrEmpty(parentFolder) &&
                                                !PlatformResolver.Aliases.ContainsKey(parentFolder) &&
                                                !PlatformResolver.LibraryOnlyAliases.ContainsKey(parentFolder))
                                               ? parentFolder
                                               : null;

                            return new Book
                            {
                                Name            = RomExtensions.CleanName(displayName),
                                Path            = args.Path,
                                IsInMixedFolder = false,
                                SeriesName      = seriesName,
                                Tags            = tags.ToArray()
                            };
                        }
                    }
                }
                catch { }
                return null;
            }

            if (RomExtensions.IsRomPath(args.Path))
            {
                if (string.Equals(Path.GetExtension(args.Path), ".bin", StringComparison.OrdinalIgnoreCase))
                {
                    if (CueParser.IsReferencedByAnyCue(args.Path))
                        return null;
                }

                if (string.Equals(Path.GetExtension(args.Path), ".cue", StringComparison.OrdinalIgnoreCase))
                {
                    var dir = Path.GetDirectoryName(args.Path) ?? string.Empty;
                    if (Directory.GetFiles(dir, "*.cue").Length == 1 &&
                        CueParser.HasResolvedBin(args.Path))
                        return null;
                }

                if (!string.Equals(Path.GetExtension(args.Path), ".j3u", StringComparison.OrdinalIgnoreCase))
                {
                    if (J3uParser.IsReferencedByAnyJ3u(args.Path))
                        return null;
                }

                var ext = Path.GetExtension(args.Path);
                var isJ3u = string.Equals(ext, ".j3u", StringComparison.OrdinalIgnoreCase);
                var isStream = string.Equals(ext, ".jstream", StringComparison.OrdinalIgnoreCase);

                var consoleTag  = _platformResolver.Resolve(args.Path);
                if (isJ3u)
                {
                    var refs = J3uParser.GetReferencedFiles(args.Path);
                    if (refs.Count > 0)
                    {
                        consoleTag = _platformResolver.Resolve(refs[0]);
                    }
                }

                if (_excludeUnsupportedPlatforms() && !isStream && PlatformResolver.IsUnsupportedPlatform(consoleTag))
                    return null;

                var regionTag   = PlatformResolver.ResolveRegions(args.Path).FirstOrDefault();
                var displayName = PlatformResolver.CleanDisplayName(
                    Path.GetFileNameWithoutExtension(args.Path) ?? string.Empty);

                var tags = new List<string> { "JellyEmu", consoleTag };
                if (!string.IsNullOrEmpty(regionTag)) tags.Add(regionTag);
                if (isJ3u) tags.Add("MultiDisc");
                if (isStream) tags.Add("Stream");

                var parentFolder = Path.GetFileName(Path.GetDirectoryName(args.Path));
                var seriesName   = (!string.IsNullOrEmpty(parentFolder) &&
                                    !PlatformResolver.Aliases.ContainsKey(parentFolder) &&
                                    !PlatformResolver.LibraryOnlyAliases.ContainsKey(parentFolder))
                                   ? parentFolder
                                   : null;

                return new Book
                {
                    Name            = RomExtensions.CleanName(displayName),
                    Path            = args.Path,
                    IsInMixedFolder = true,
                    SeriesName      = seriesName,
                    Tags            = tags.ToArray()
                };
            }

            if (RomExtensions.IsPico8Path(args.Path))
            {
                var displayName = args.Path.EndsWith(".p8.png", StringComparison.OrdinalIgnoreCase)
                    ? Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(args.Path))
                    : Path.GetFileNameWithoutExtension(args.Path);

                displayName = PlatformResolver.CleanDisplayName(displayName ?? string.Empty);

                var parentFolder = Path.GetFileName(Path.GetDirectoryName(args.Path));
                var seriesName   = (!string.IsNullOrEmpty(parentFolder) &&
                                    !PlatformResolver.Aliases.ContainsKey(parentFolder) &&
                                    !PlatformResolver.LibraryOnlyAliases.ContainsKey(parentFolder))
                                   ? parentFolder
                                   : null;

                return new Book
                {
                    Name            = RomExtensions.CleanName(displayName),
                    Path            = args.Path,
                    IsInMixedFolder = true,
                    SeriesName      = seriesName,
                    Tags            = new[] { "JellyEmu", "PICO-8" }
                };
            }

            return null;
        }
    }
}