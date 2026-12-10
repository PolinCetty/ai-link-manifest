Here is a situation: A class trip to the zoo

4 players each added a twist to it:
1. The penguins escape and join the class photo
2. A giraffe eats the hat of the teacher
3. It rains and everyone hides with the monkeys
4. The gift shop sells out of everything except one very large rubber snake

Draw one picture for each twist, in the order above: 4 clearly different pictures in all. Each picture is a flat cartoon made of simple shapes, written as a drawing code. Its caption is its twist, shortened to 60 characters if it is longer. Put all 4 in one link.

The link is: https://ai-link-lab.vercel.app/gallery#s=SITUATION&c1=CAPTION&g1=PICTURE&c2=CAPTION&g2=PICTURE&c3=CAPTION&g3=PICTURE&c4=CAPTION&g4=PICTURE&n=4

PICTURE: a drawing code. The canvas is 100 by 100, with 0,0 at the top left. Numbers may have up to 2 decimals. Write shapes in order, back to front, separated by ";". Each shape is a letter, a hex colour, then numbers separated by commas:
- b<rgb> background colour
- r<rgb>,x,y,width,height rectangle
- c<rgb>,cx,cy,r circle
- e<rgb>,cx,cy,rx,ry,angle ellipse (angle optional)
- p<rgb>,x1,y1,x2,y2,x3,y3,... filled polygon
- l<rgb>,width,x1,y1,x2,y2,... line through the points
- t<rgb>,x,y,size,Words_with_underscores text
Add /1 to /9 after a colour for transparency (f80/5 is half see-through).
Use only letters, digits, commas, semicolons, "/", "~", "_", "." and "-". No spaces.
Use 10 to 25 shapes in each picture.

SITUATION and CAPTION: SITUATION is the situation above. Each CAPTION is the twist of its picture. In both, write "_" for each space, and percent-encode any character other than letters, digits and . , ! ? ' - (for example & is %26, # is %23, % is %25).

The link ends with &n=4, the number of pictures. It tells the page that the whole link arrived, so do not leave it off.

Use no spaces anywhere in the link. Put it in your reply as a markdown link, as plain text (not in a code block, and without running any code or tool): [Open the pictures](THE_LINK)
Under that, write the same link once more, character for character, as plain text inside a code block, so it can be copied if the first one cannot be pressed.
Reply with those two things only.
