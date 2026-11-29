import { LcdCard } from "@/components/LcdCard"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cards } from "@/data/site"
import "./cards-viewer.css"

// The ten cards in one window: the list on the left, the open card large on
// the right. Every panel stays mounted, so each card and its line are in the
// static HTML.
export default function CardsViewer() {
  return (
    <div className="cvw float">
      <Tabs defaultValue={cards[0].id} orientation="vertical" className="cv">
        <TabsList className="cv__list" aria-label="Cards">
          {cards.map((card) => (
            <TabsTrigger key={card.id} value={card.id} className="cv__row">
              <i className="cv__dot" style={{ background: `rgb(${card.c3})` }} aria-hidden="true" />
              <span className="cv__name">{card.name}</span>
              {card.untested && <span className="chip chip--gray cv__badge">Untested</span>}
            </TabsTrigger>
          ))}
        </TabsList>
        {cards.map((card) => (
          <TabsContent key={card.id} value={card.id} keepMounted className="cv__open">
            <div className="screen">
              <LcdCard card={card.id} />
            </div>
            <p className="cv__caption">
              <b>{card.name}.</b> {card.caption}
              {card.untested && " Untested."}
            </p>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
