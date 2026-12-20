using System.Text.Json;
using JellyEmu.Controllers;
using Xunit;

namespace JellyEmu.Tests
{
    /// <summary>
    /// Stored prefs (audioEq, controls) are rendered raw inside a script block on the
    /// anonymous play pages, so they must never be able to close the block or break out.
    /// </summary>
    public class PlayTemplateJsonTests
    {
        [Theory]
        [InlineData("{}</script><script>alert(1)</script>")] // trailing payload after valid JSON
        [InlineData("1};alert(1);//")]
        [InlineData("[1,2]")]                                  // valid JSON but not an object
        [InlineData("\"str\"")]
        [InlineData("not json")]
        [InlineData("")]
        [InlineData("   ")]
        [InlineData(null)]
        public void SafeJsonObject_ReturnsFallback_ForNonObjects(string? input)
        {
            Assert.Equal("FALLBACK", JellyEmuPlayController.SafeJsonObject(input, "FALLBACK"));
        }

        [Theory]
        [InlineData("{\"x\":\"</script><script>alert(1)</script>\"}")]
        [InlineData("{\"</script><script>alert(1)</script>\":1}")]
        [InlineData("{\"x\":\"\\u003c/script>\"}")]
        [InlineData("{\"x\":\"a\u2028b\u2029c\"}")]
        public void SafeJsonObject_EscapesScriptBreakouts(string input)
        {
            var output = JellyEmuPlayController.SafeJsonObject(input, "{}");

            Assert.DoesNotContain("<", output);
            Assert.DoesNotContain(">", output);
            Assert.DoesNotContain("\u2028", output);
            Assert.DoesNotContain("\u2029", output);
            // Same data after the round trip, just encoded.
            Assert.True(JsonElement.DeepEquals(
                JsonDocument.Parse(input).RootElement,
                JsonDocument.Parse(output).RootElement));
        }

        [Theory]
        [InlineData(" 4242 ", 4242)]
        [InlineData("1", 1)]
        [InlineData(null, null)]
        [InlineData("", null)]
        [InlineData("0", null)]
        [InlineData("-1", null)]
        [InlineData("12.5", null)]
        [InlineData("1e3", null)]
        [InlineData("2147483648", null)]
        [InlineData("</script>", null)]
        public void PlayerTemplate_RendersOnlyAValidRetroAchievementsGameId(string? input, int? expected)
        {
            var id = JellyEmuPlayController.ParseRetroAchievementsGameId(input);
            Assert.Equal(expected, id);

            using var resource = typeof(JellyEmuPlayController).Assembly
                .GetManifestResourceStream("JellyEmu.Templates.player.html");
            Assert.NotNull(resource);
            using var reader = new System.IO.StreamReader(resource!);
            var template = Scriban.Template.Parse(reader.ReadToEnd());
            Assert.False(template.HasErrors);
            var html = template.Render(new { retro_achievements_game_id_json = JsonSerializer.Serialize(id) });
            Assert.Contains($"retroAchievementsGameId: {JsonSerializer.Serialize(expected)},", html);
        }

        [Fact]
        public void SafeJsonObject_PreservesLegitimateObjects()
        {
            const string input = "{\"bands\":[1.5,-2,0],\"enabled\":true,\"btn\":{\"a\":\"KeyX\"}}";
            var output = JellyEmuPlayController.SafeJsonObject(input, "{}");
            Assert.True(JsonElement.DeepEquals(
                JsonDocument.Parse(input).RootElement,
                JsonDocument.Parse(output).RootElement));
        }
    }
}
