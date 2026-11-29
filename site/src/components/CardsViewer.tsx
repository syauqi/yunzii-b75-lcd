import { LcdCard } from "@/components/LcdCard"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cards } from "@/data/site"
import "./cards-viewer.css"

// The ten cards in one frame: the list on the left, the open card large on
// the right. Every panel stays mounted, so each card and its line are in the
// static HTML.
export default function CardsViewer() {
  return (
    <Tabs defaultValue={cards[0].id} orientation="vertical" className="cv ui ui-cards tw">
      <TabsList className="cv__list" aria-label="Cards">
        {cards.map((card) => (
          <TabsTrigger key={card.id} value={card.id} className="cv__row">
            <i className="cv__dot" style={{ background: `rgb(${card.c3})` }} aria-hidden="true" />
            <span className="cv__name">{card.name}</span>
            {card.untested && (
              <Badge variant="outline" className="cv__badge">
                Untested
              </Badge>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      {cards.map((card) => (
        <TabsContent key={card.id} value={card.id} keepMounted className="cv__open">
          <p className="cv__caption">
            <b>{card.name}.</b> {card.caption}
            {card.untested && " Untested."}
          </p>
          <LcdCard card={card.id} className="cv__card" />
        </TabsContent>
      ))}
    </Tabs>
  )
}
