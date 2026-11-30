<?php

declare(strict_types=1);

namespace Sigmx\Tests;

use PHPUnit\Framework\TestCase;
use Sigmx\Signals;
use Sigmx\SignalsError;
use Sigmx\Sigmx;
use Sigmx\Stream;

final class SigmxTest extends TestCase
{
    public function testPatchElementsMatchesTheJavaScriptWireFormat(): void
    {
        $e = Sigmx::patchElements("<ul id=\"a\">\n<li>x</li>\n</ul>", '#list', 'inner', '7', 1000);
        $this->assertSame(
            "id: 7\nretry: 1000\nevent: sigmx-patch-elements\ndata: selector #list\ndata: mode inner\n"
            . "data: elements <ul id=\"a\">\ndata: elements <li>x</li>\ndata: elements </ul>\n\n",
            $e->format(),
        );
    }

    public function testOuterModeIsLeftOut(): void
    {
        $this->assertSame(['elements <p id="p"></p>'], Sigmx::patchElements('<p id="p"></p>', mode: 'outer')->lines);
    }

    public function testUnknownModeIsRejected(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        Sigmx::patchElements('<p></p>', mode: 'sideways');
    }

    public function testNewlinesInIdOrNameCannotInjectFields(): void
    {
        $this->assertStringStartsWith("id: 1 event: evil\nevent: sigmx-patch-signals", Sigmx::patchSignals([], id: "1\nevent: evil")->format());
    }

    public function testPatchSignals(): void
    {
        $this->assertSame("event: sigmx-patch-signals\ndata: onlyIfMissing true\ndata: signals {\"a\":1,\"url\":\"/x\"}\n\n", Sigmx::patchSignals(['a' => 1, 'url' => '/x'], true)->format());
        $this->assertSame(['signals {}'], Sigmx::patchSignals([])->lines);
    }

    public function testRemoveSignalsBuildsANullPatch(): void
    {
        $this->assertSame(['signals {"user":{"email":null,"name":null},"x":null}'], Sigmx::removeSignals(['user.email', 'user.name', 'x'])->lines);
    }

    public function testExecuteScriptAppendsToBody(): void
    {
        $this->assertSame(['selector body', 'mode append', 'elements <script data-init="el.remove()">alert(1)</script>'], Sigmx::executeScript('alert(1)')->lines);
    }

    public function testReadSignalsFromEachTransport(): void
    {
        $this->assertSame(['q' => 'kettle'], Signals::read('GET', '', ['sigmx' => '{"q":"kettle"}'], ''));
        $this->assertSame(['q' => 'kettle'], Signals::read('get', '', ['q' => 'kettle'], ''));
        $this->assertSame(['n' => 2], Signals::read('POST', 'application/json; charset=utf-8', [], '{"n":2}'));
        $this->assertSame([], Signals::read('POST', 'application/json', [], ''));
        $this->assertSame(['a' => 'b'], Signals::read('POST', 'application/x-www-form-urlencoded', [], '', ['a' => 'b']));
    }

    public function testReadSignalsRejectsBadInput(): void
    {
        foreach (['{bad', '[1,2]', '"str"'] as $body) {
            try {
                Signals::read('POST', 'application/json', [], $body);
                $this->fail("accepted {$body}");
            } catch (SignalsError $e) {
                $this->assertSame(400, $e->status);
            }
        }
    }

    public function testStreamWritesEachEvent(): void
    {
        $chunks = [];
        $s = new Stream(function (string $c) use (&$chunks) {
            $chunks[] = $c;
        });
        $s->patchSignals(['p' => 1])->removeElements('#x');
        $this->assertCount(2, $chunks);
        $this->assertSame("event: sigmx-patch-elements\ndata: selector #x\ndata: mode remove\n\n", $chunks[1]);
    }

    public function testRequestHelpers(): void
    {
        $this->assertTrue(Sigmx::isSigmxRequest(['HTTP_SIGMX_REQUEST' => 'true']));
        $this->assertFalse(Sigmx::isSigmxRequest([]));
        $this->assertSame('4', Sigmx::lastEventId(['HTTP_LAST_EVENT_ID' => '4']));
        $this->assertNull(Sigmx::lastEventId(['HTTP_LAST_EVENT_ID' => '']));
    }
}
