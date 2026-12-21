// Quotes that push toward action and growth, shown when the day is slipping:
// the pause and lock screens before a watched app, Mini Josh's card on Today
// once phone time has him drifting, and the low-day card (gentler ones there).
//
// Josh asked for these (2026-12-21): "quotes that encourage action and growth
// ... when I am getting distracted or not being as strong as I can".
//
// Attributions were checked against the usual misquote traps (Quote
// Investigator, Wikiquote's "misattributed" lists). Quotes famously pinned on
// the wrong person (the Twain frog, the Churchill "success is not final", the
// Gandhi "be the change", most Einstein lines) are left out on purpose rather
// than kept under a hedged name. Keep it that way when adding: if you can't
// name the person who really said it, use "Proverb" or leave it out.
//
// Copy rule from the phone nudges: encourage, never shame. A quote that reads
// as a scolding (e.g. Proverbs 6:6, "Go to the ant, you sluggard") stays out.
//
// Pure: no DB, safe on the client.

export type QuoteTheme =
  /** Getting going: the first step, starting now. */
  | "start"
  /** Attention: saying no, one thing at a time. */
  | "focus"
  /** Doing it when you don't feel like it; habits and systems. */
  | "discipline"
  /** Getting better: learning, failing forward, patience. */
  | "growth"
  /** Risk, fear, being seen trying. */
  | "courage"
  /** Training, running, the body. */
  | "body"
  /** Making things, shipping, startups (Dash). */
  | "build"
  /** Faith lines (Josh goes to mass). */
  | "faith"
  /** Kind on a hard day: rest, small steps, starting again. */
  | "gentle";

export type ActionQuote = {
  text: string;
  by: string;
  /** Where it's from, when that's known and short. */
  source?: string;
  themes: QuoteTheme[];
};

export const ACTION_QUOTES: ActionQuote[] = [
  // Starting
  { text: "A journey of a thousand miles begins with a single step.", by: "Lao Tzu", source: "Tao Te Ching", themes: ["start", "gentle"] },
  { text: "Well begun is half done.", by: "Aristotle", themes: ["start"] },
  { text: "The best time to plant a tree was 20 years ago. The second best time is now.", by: "Proverb", themes: ["start", "growth"] },
  { text: "Do what you can, with what you have, where you are.", by: "Theodore Roosevelt", source: "quoting Squire Bill Widener", themes: ["start", "gentle"] },
  { text: "Start where you are. Use what you have. Do what you can.", by: "Arthur Ashe", themes: ["start", "gentle"] },
  { text: "Small deeds done are better than great deeds planned.", by: "Peter Marshall", themes: ["start"] },
  { text: "Well done is better than well said.", by: "Benjamin Franklin", source: "Poor Richard's Almanack", themes: ["start", "build"] },
  { text: "Someday is not a day of the week.", by: "Janet Dailey", themes: ["start"] },
  { text: "A year from now you may wish you had started today.", by: "Karen Lamb", themes: ["start"] },
  { text: "Don't wait. The time will never be just right.", by: "Napoleon Hill", themes: ["start"] },
  { text: "The most difficult thing is the decision to act; the rest is merely tenacity.", by: "Amelia Earhart", themes: ["start", "courage"] },
  { text: "The most effective way to do it, is to do it.", by: "Amelia Earhart", themes: ["start"] },
  { text: "While we are postponing, life speeds by.", by: "Seneca", source: "Letters to Lucilius", themes: ["start"] },
  { text: "Begin at once to live, and count each separate day as a separate life.", by: "Seneca", source: "Letters to Lucilius", themes: ["start", "gentle"] },
  { text: "Even if you're on the right track, you'll get run over if you just sit there.", by: "Will Rogers", themes: ["start"] },
  { text: "Inspiration is for amateurs. The rest of us just show up and get to work.", by: "Chuck Close", themes: ["start", "discipline", "build"] },
  { text: "Inspiration exists, but it has to find you working.", by: "Pablo Picasso", themes: ["start", "build"] },
  { text: "The man who moves a mountain begins by carrying away small stones.", by: "Proverb", themes: ["start", "gentle"] },
  { text: "Nothing is particularly hard if you divide it into small jobs.", by: "Henry Ford", themes: ["start", "gentle"] },
  { text: "Your future is created by what you do today, not tomorrow.", by: "Robert Kiyosaki", themes: ["start"] },
  { text: "The best preparation for tomorrow is doing your best today.", by: "H. Jackson Brown Jr.", themes: ["start", "discipline"] },
  { text: "Knowing is not enough; we must apply. Willing is not enough; we must do.", by: "Johann Wolfgang von Goethe", themes: ["start", "growth"] },
  { text: "Action may not always bring happiness; but there is no happiness without action.", by: "Benjamin Disraeli", themes: ["start"] },
  { text: "Action is the antidote to despair.", by: "Joan Baez", themes: ["start", "gentle"] },
  { text: "Act as if what you do makes a difference. It does.", by: "William James", themes: ["start", "gentle"] },
  { text: "You miss 100% of the shots you don't take.", by: "Wayne Gretzky", themes: ["start", "courage"] },
  { text: "Life is like riding a bicycle. To keep your balance you must keep moving.", by: "Albert Einstein", source: "letter to his son Eduard, 1930", themes: ["start", "gentle"] },
  { text: "If you can't fly then run, if you can't run then walk, if you can't walk then crawl, but whatever you do you have to keep moving forward.", by: "Martin Luther King Jr.", themes: ["start", "gentle", "courage"] },
  { text: "Don't watch the clock; do what it does. Keep going.", by: "Sam Levenson", themes: ["start", "discipline"] },
  { text: "At dawn, when you have trouble getting out of bed, tell yourself: I have to go to work, as a human being.", by: "Marcus Aurelius", source: "Meditations 5.1", themes: ["start", "discipline"] },
  { text: "First say to yourself what you would be; and then do what you have to do.", by: "Epictetus", source: "Discourses", themes: ["start", "growth"] },
  { text: "How long are you going to wait before you demand the best for yourself?", by: "Epictetus", source: "Enchiridion", themes: ["start", "growth"] },

  // Focus and time
  { text: "How we spend our days is, of course, how we spend our lives.", by: "Annie Dillard", source: "The Writing Life", themes: ["focus"] },
  { text: "It is not that we have a short time to live, but that we waste a lot of it.", by: "Seneca", source: "On the Shortness of Life", themes: ["focus"] },
  { text: "Lost time is never found again.", by: "Benjamin Franklin", source: "Poor Richard's Almanack", themes: ["focus"] },
  { text: "Dost thou love life? Then do not squander time, for that's the stuff life is made of.", by: "Benjamin Franklin", source: "Poor Richard's Almanack", themes: ["focus"] },
  { text: "Time is what we want most, but what we use worst.", by: "William Penn", themes: ["focus"] },
  { text: "You will never find time for anything. If you want time, you must make it.", by: "Charles Buxton", themes: ["focus"] },
  { text: "Until we can manage time, we can manage nothing else.", by: "Peter Drucker", themes: ["focus"] },
  { text: "There is nothing so useless as doing efficiently that which should not be done at all.", by: "Peter Drucker", themes: ["focus", "build"] },
  { text: "The key is not to prioritize what's on your schedule, but to schedule your priorities.", by: "Stephen Covey", themes: ["focus"] },
  { text: "The main thing is to keep the main thing the main thing.", by: "Stephen Covey", themes: ["focus"] },
  { text: "Begin with the end in mind.", by: "Stephen Covey", themes: ["focus"] },
  { text: "What is important is seldom urgent and what is urgent is seldom important.", by: "Dwight D. Eisenhower", themes: ["focus"] },
  { text: "Plans are worthless, but planning is everything.", by: "Dwight D. Eisenhower", themes: ["focus"] },
  { text: "Focus is a matter of deciding what things you're not going to do.", by: "John Carmack", themes: ["focus", "build"] },
  { text: "Focus means saying no to the hundred other good ideas.", by: "Steve Jobs", source: "WWDC 1997", themes: ["focus", "build"] },
  { text: "Concentrate all your thoughts upon the work at hand. The sun's rays do not burn until brought to a focus.", by: "Alexander Graham Bell", themes: ["focus"] },
  { text: "My experience is what I agree to attend to.", by: "William James", source: "The Principles of Psychology", themes: ["focus"] },
  { text: "Clarity about what matters provides clarity about what does not.", by: "Cal Newport", themes: ["focus"] },
  { text: "Who you are, what you think, feel, and do, what you love, is the sum of what you focus on.", by: "Winifred Gallagher", source: "Rapt", themes: ["focus"] },
  { text: "Where focus goes, energy flows.", by: "Tony Robbins", themes: ["focus"] },
  { text: "Attention is the rarest and purest form of generosity.", by: "Simone Weil", themes: ["focus", "gentle"] },
  { text: "Either you run the day or the day runs you.", by: "Jim Rohn", themes: ["focus", "discipline"] },
  { text: "If a man knows not to which port he sails, no wind is favorable.", by: "Seneca", themes: ["focus"] },
  { text: "You could leave life right now. Let that determine what you do and say and think.", by: "Marcus Aurelius", source: "Meditations 2.11", themes: ["focus"] },
  { text: "If today were the last day of my life, would I want to do what I am about to do today?", by: "Steve Jobs", source: "Stanford, 2005", themes: ["focus"] },
  { text: "Your time is limited, so don't waste it living someone else's life.", by: "Steve Jobs", source: "Stanford, 2005", themes: ["focus", "courage"] },
  { text: "As is a tale, so is life: not how long it is, but how good it is, is what matters.", by: "Seneca", themes: ["focus"] },
  { text: "Be quick, but don't hurry.", by: "John Wooden", themes: ["focus"] },
  { text: "Don't say you don't have enough time. You have exactly the same number of hours per day that were given to Helen Keller, Pasteur, Michelangelo, Mother Teresa, Leonardo da Vinci, Thomas Jefferson, and Albert Einstein.", by: "H. Jackson Brown Jr.", themes: ["focus"] },

  // Discipline and habits
  { text: "We are what we repeatedly do. Excellence, then, is not an act, but a habit.", by: "Will Durant", source: "summing up Aristotle", themes: ["discipline", "growth"] },
  { text: "You do not rise to the level of your goals. You fall to the level of your systems.", by: "James Clear", source: "Atomic Habits", themes: ["discipline"] },
  { text: "Every action you take is a vote for the type of person you wish to become.", by: "James Clear", source: "Atomic Habits", themes: ["discipline", "growth"] },
  { text: "Never miss twice.", by: "James Clear", themes: ["discipline", "gentle"] },
  { text: "Discipline equals freedom.", by: "Jocko Willink", themes: ["discipline"] },
  { text: "Hard choices, easy life. Easy choices, hard life.", by: "Jerzy Gregorek", themes: ["discipline"] },
  { text: "Discipline is choosing between what you want now and what you want most.", by: "Augusta F. Kantra", themes: ["discipline", "focus"] },
  { text: "We must all suffer one of two things: the pain of discipline or the pain of regret.", by: "Jim Rohn", themes: ["discipline"] },
  { text: "Don't wish it were easier, wish you were better.", by: "Jim Rohn", themes: ["discipline", "growth"] },
  { text: "If you really want to do something, you'll find a way. If you don't, you'll find an excuse.", by: "Jim Rohn", themes: ["discipline"] },
  { text: "Motivation is what gets you started. Habit is what keeps you going.", by: "Jim Ryun", themes: ["discipline", "start"] },
  { text: "Success is the sum of small efforts, repeated day in and day out.", by: "Robert Collier", themes: ["discipline", "gentle"] },
  { text: "What you do every day matters more than what you do once in a while.", by: "Gretchen Rubin", themes: ["discipline"] },
  { text: "Hard work beats talent when talent doesn't work hard.", by: "Tim Notke", themes: ["discipline"] },
  { text: "Genius is one percent inspiration, ninety-nine percent perspiration.", by: "Thomas Edison", themes: ["discipline", "build"] },
  { text: "The successful person has the habit of doing the things failures don't like to do.", by: "Albert E. N. Gray", source: "The Common Denominator of Success", themes: ["discipline"] },
  { text: "Patience, persistence and perspiration make an unbeatable combination for success.", by: "Napoleon Hill", themes: ["discipline"] },
  { text: "Make each day your masterpiece.", by: "John Wooden", themes: ["discipline", "start"] },
  { text: "Failing to prepare is preparing to fail.", by: "John Wooden", themes: ["discipline"] },
  { text: "It's the little details that are vital. Little things make big things happen.", by: "John Wooden", themes: ["discipline", "build"] },
  { text: "Do not let what you cannot do interfere with what you can do.", by: "John Wooden", themes: ["discipline", "gentle"] },
  { text: "Waste no more time arguing about what a good man should be. Be one.", by: "Marcus Aurelius", source: "Meditations 10.16", themes: ["discipline"] },
  { text: "No man is free who is not master of himself.", by: "Epictetus", themes: ["discipline"] },
  { text: "Don't explain your philosophy. Embody it.", by: "Epictetus", themes: ["discipline"] },
  { text: "Make the best use of what is in your power, and take the rest as it happens.", by: "Epictetus", themes: ["discipline", "gentle"] },
  { text: "No man was ever wise by chance.", by: "Seneca", themes: ["discipline", "growth"] },
  { text: "Perfection is not attainable, but if we chase perfection we can catch excellence.", by: "Vince Lombardi", themes: ["discipline", "growth"] },
  { text: "The difference between ordinary and extraordinary is that little extra.", by: "Jimmy Johnson", themes: ["discipline"] },
  { text: "Eighty percent of success is showing up.", by: "Woody Allen", themes: ["discipline", "gentle"] },
  { text: "Stay committed to your decisions, but stay flexible in your approach.", by: "Tony Robbins", themes: ["discipline"] },
  { text: "The two most powerful warriors are patience and time.", by: "Leo Tolstoy", source: "War and Peace", themes: ["discipline", "growth"] },
  { text: "Never give in, never, never, never.", by: "Winston Churchill", source: "Harrow School, 1941", themes: ["discipline", "courage"] },
  { text: "Nobody cares. Work harder.", by: "Cameron Hanes", themes: ["discipline", "body"] },
  { text: "Stay hard.", by: "David Goggins", themes: ["discipline", "body"] },
  { text: "You are in danger of living a life so comfortable and soft that you will die without ever realizing your true potential.", by: "David Goggins", source: "Can't Hurt Me", themes: ["discipline", "growth"] },

  // Growth
  { text: "Ever tried. Ever failed. No matter. Try again. Fail again. Fail better.", by: "Samuel Beckett", source: "Worstward Ho", themes: ["growth", "gentle"] },
  { text: "Failure is simply the opportunity to begin again, this time more intelligently.", by: "Henry Ford", source: "My Life and Work", themes: ["growth", "gentle"] },
  { text: "Fall seven times, stand up eight.", by: "Japanese proverb", themes: ["growth", "gentle"] },
  { text: "Be not afraid of growing slowly; be afraid only of standing still.", by: "Chinese proverb", themes: ["growth", "gentle"] },
  { text: "The expert in anything was once a beginner.", by: "Helen Hayes", themes: ["growth", "gentle"] },
  { text: "I am always doing that which I cannot do, in order that I may learn how to do it.", by: "Pablo Picasso", themes: ["growth", "build"] },
  { text: "Have no fear of perfection; you'll never reach it.", by: "Salvador Dalí", themes: ["growth", "build"] },
  { text: "The perfect is the enemy of the good.", by: "Voltaire", themes: ["growth", "build"] },
  { text: "Do the best you can until you know better. Then when you know better, do better.", by: "Maya Angelou", themes: ["growth", "gentle"] },
  { text: "You can't use up creativity. The more you use, the more you have.", by: "Maya Angelou", themes: ["growth", "build"] },
  { text: "What got you here won't get you there.", by: "Marshall Goldsmith", themes: ["growth"] },
  { text: "If it doesn't challenge you, it doesn't change you.", by: "Fred DeVito", themes: ["growth", "body"] },
  { text: "Growth is painful. Change is painful. But nothing is as painful as staying stuck somewhere you don't belong.", by: "Mandy Hale", themes: ["growth", "courage"] },
  { text: "Difficulties strengthen the mind, as labor does the body.", by: "Seneca", themes: ["growth", "body"] },
  { text: "The impediment to action advances action. What stands in the way becomes the way.", by: "Marcus Aurelius", source: "Meditations 5.20", themes: ["growth", "courage"] },
  { text: "The obstacle is the way.", by: "Ryan Holiday", themes: ["growth", "courage"] },
  { text: "If you want to improve, be content to be thought foolish and stupid.", by: "Epictetus", source: "Enchiridion", themes: ["growth", "courage"] },
  { text: "Everyone thinks of changing the world, but no one thinks of changing himself.", by: "Leo Tolstoy", themes: ["growth"] },
  { text: "When we are no longer able to change a situation, we are challenged to change ourselves.", by: "Viktor Frankl", source: "Man's Search for Meaning", themes: ["growth", "gentle"] },
  { text: "He who has a why to live can bear almost any how.", by: "Friedrich Nietzsche", themes: ["growth", "courage"] },
  { text: "The unexamined life is not worth living.", by: "Socrates", source: "Plato's Apology", themes: ["growth"] },
  { text: "Know thyself.", by: "Delphic maxim", themes: ["growth"] },
  { text: "We are what we pretend to be, so we must be careful about what we pretend to be.", by: "Kurt Vonnegut", source: "Mother Night", themes: ["growth"] },
  { text: "The best thing for being sad is to learn something.", by: "T. H. White", source: "The Once and Future King", themes: ["growth", "gentle"] },
  { text: "Absorb what is useful, discard what is useless, add what is specifically your own.", by: "Bruce Lee", themes: ["growth", "build"] },
  { text: "Things turn out best for the people who make the best of the way things turn out.", by: "John Wooden", themes: ["growth", "gentle"] },
  { text: "Great things are done by a series of small things brought together.", by: "Vincent van Gogh", source: "letter to Theo", themes: ["growth", "build", "gentle"] },
  { text: "You can't connect the dots looking forward; you can only connect them looking backwards.", by: "Steve Jobs", source: "Stanford, 2005", themes: ["growth", "gentle"] },
  { text: "Don't be afraid to give up the good to go for the great.", by: "John D. Rockefeller", themes: ["growth", "courage"] },
  { text: "It's not the mountain we conquer but ourselves.", by: "Edmund Hillary", themes: ["growth", "body", "courage"] },

  // Courage
  { text: "It is not the critic who counts. The credit belongs to the man who is actually in the arena.", by: "Theodore Roosevelt", source: "Citizenship in a Republic, 1910", themes: ["courage", "build"] },
  { text: "We suffer more often in imagination than in reality.", by: "Seneca", source: "Letters to Lucilius", themes: ["courage", "gentle"] },
  { text: "It's not because things are difficult that we dare not venture. It's because we dare not venture that they are difficult.", by: "Seneca", themes: ["courage"] },
  { text: "Fortune favors the bold.", by: "Virgil", source: "Aeneid", themes: ["courage"] },
  { text: "Ships in harbor are safe, but that's not what ships are built for.", by: "John A. Shedd", source: "Salt from My Attic", themes: ["courage"] },
  { text: "Do one thing every day that scares you.", by: "Mary Schmich", themes: ["courage"] },
  { text: "Life shrinks or expands in proportion to one's courage.", by: "Anaïs Nin", themes: ["courage"] },
  { text: "Life is either a daring adventure or nothing.", by: "Helen Keller", themes: ["courage"] },
  { text: "Character cannot be developed in ease and quiet.", by: "Helen Keller", themes: ["courage", "growth"] },
  { text: "What we fear doing most is usually what we most need to do.", by: "Tim Ferriss", themes: ["courage"] },
  { text: "A person's success in life can usually be measured by the number of uncomfortable conversations he or she is willing to have.", by: "Tim Ferriss", themes: ["courage"] },
  { text: "The cave you fear to enter holds the treasure you seek.", by: "Joseph Campbell", themes: ["courage"] },
  { text: "Courage is grace under pressure.", by: "Ernest Hemingway", themes: ["courage"] },
  { text: "The best way out is always through.", by: "Robert Frost", source: "A Servant to Servants", themes: ["courage", "gentle"] },
  { text: "Pressure is a privilege.", by: "Billie Jean King", themes: ["courage", "body"] },
  { text: "Champions keep playing until they get it right.", by: "Billie Jean King", themes: ["courage", "discipline"] },
  { text: "What would you attempt to do if you knew you could not fail?", by: "Robert H. Schuller", themes: ["courage", "build"] },
  { text: "If you hear a voice within you say 'you cannot paint,' then by all means paint, and that voice will be silenced.", by: "Vincent van Gogh", themes: ["courage", "build"] },
  { text: "The time is always right to do what is right.", by: "Martin Luther King Jr.", themes: ["courage"] },
  { text: "Live as if you were living already for the second time and as if you had acted the first time as wrongly as you are about to act now.", by: "Viktor Frankl", source: "Man's Search for Meaning", themes: ["courage", "focus"] },
  { text: "When something is important enough, you do it even if the odds are not in your favor.", by: "Elon Musk", themes: ["courage", "build"] },
  { text: "If you're offered a seat on a rocket ship, don't ask what seat. Just get on.", by: "Eric Schmidt", source: "to Sheryl Sandberg", themes: ["courage"] },

  // Building (Dash)
  { text: "Real artists ship.", by: "Steve Jobs", themes: ["build"] },
  { text: "Stay hungry. Stay foolish.", by: "Steve Jobs", source: "Stanford, 2005, from the Whole Earth Catalog", themes: ["build", "courage"] },
  { text: "The only way to do great work is to love what you do.", by: "Steve Jobs", source: "Stanford, 2005", themes: ["build"] },
  { text: "Be a yardstick of quality.", by: "Steve Jobs", themes: ["build"] },
  { text: "If you are not embarrassed by the first version of your product, you've launched too late.", by: "Reid Hoffman", themes: ["build", "courage"] },
  { text: "Make something people want.", by: "Paul Graham", themes: ["build"] },
  { text: "Live in the future, then build what's missing.", by: "Paul Graham", source: "How to Get Startup Ideas", themes: ["build"] },
  { text: "Done is better than perfect.", by: "Facebook office poster", themes: ["build", "start"] },
  { text: "Talk is cheap. Show me the code.", by: "Linus Torvalds", themes: ["build", "start"] },
  { text: "The best way to predict the future is to invent it.", by: "Alan Kay", themes: ["build"] },
  { text: "Ideas are easy. Implementation is hard.", by: "Guy Kawasaki", themes: ["build"] },
  { text: "Your most unhappy customers are your greatest source of learning.", by: "Bill Gates", source: "Business @ the Speed of Thought", themes: ["build", "growth"] },
  { text: "Chase the vision, not the money; the money will end up following you.", by: "Tony Hsieh", themes: ["build"] },
  { text: "If you don't build your dream, someone else will hire you to help them build theirs.", by: "Tony Gaskins", themes: ["build", "courage"] },
  { text: "I never dreamed about success. I worked for it.", by: "Estée Lauder", themes: ["build", "discipline"] },
  { text: "Be so good they can't ignore you.", by: "Steve Martin", themes: ["build", "discipline"] },
  { text: "Either write something worth reading or do something worth writing.", by: "Benjamin Franklin", source: "Poor Richard's Almanack", themes: ["build"] },
  { text: "If you want to go fast, go alone. If you want to go far, go together.", by: "Proverb", themes: ["build"] },
  { text: "Alone we can do so little; together we can do so much.", by: "Helen Keller", themes: ["build"] },

  // Body
  { text: "I hated every minute of training, but I said, 'Don't quit. Suffer now and live the rest of your life as a champion.'", by: "Muhammad Ali", themes: ["body", "discipline"] },
  { text: "The miracle isn't that I finished. The miracle is that I had the courage to start.", by: "John Bingham", themes: ["body", "start", "gentle"] },
  { text: "Run when you can, walk if you have to, crawl if you must; just never give up.", by: "Dean Karnazes", themes: ["body", "gentle"] },
  { text: "If you want to run, run a mile. If you want to experience a different life, run a marathon.", by: "Emil Zátopek", themes: ["body", "courage"] },
  { text: "The competition is against the little voice inside you that wants you to quit.", by: "George Sheehan", themes: ["body", "discipline"] },
  { text: "Swim 2.4 miles! Bike 112 miles! Run 26.2 miles! Brag for the rest of your life!", by: "John Collins", source: "the first Ironman, 1978", themes: ["body", "courage"] },
  { text: "Gold medals aren't really made of gold. They're made of sweat, determination, and a hard-to-find alloy called guts.", by: "Dan Gable", themes: ["body", "discipline"] },
  { text: "The more you sweat in practice, the less you bleed in battle.", by: "Military proverb", themes: ["body", "discipline"] },
  { text: "Take care of your body. It's the only place you have to live.", by: "Jim Rohn", themes: ["body", "gentle"] },
  { text: "When you think you're done, you're only at 40% of what your body is capable of.", by: "David Goggins", themes: ["body", "discipline"] },

  // Faith
  { text: "Whatever you do, work at it with all your heart.", by: "Colossians 3:23", themes: ["faith", "discipline"] },
  { text: "For God gave us a spirit not of fear but of power and love and self-control.", by: "2 Timothy 1:7", themes: ["faith", "courage"] },
  { text: "Commit to the Lord whatever you do, and he will establish your plans.", by: "Proverbs 16:3", themes: ["faith", "start"] },
  { text: "Be who God meant you to be and you will set the world on fire.", by: "St. Catherine of Siena", themes: ["faith", "courage"] },
  { text: "The glory of God is man fully alive.", by: "St. Irenaeus", themes: ["faith", "growth"] },
  { text: "Pray, hope, and don't worry.", by: "St. Padre Pio", themes: ["faith", "gentle"] },
  { text: "Be not afraid!", by: "St. John Paul II", themes: ["faith", "courage"] },
  { text: "Not all of us can do great things. But we can do small things with great love.", by: "St. Teresa of Calcutta", themes: ["faith", "gentle"] },

  // Gentle (low days)
  { text: "Almost everything will work again if you unplug it for a few minutes, including you.", by: "Anne Lamott", themes: ["gentle"] },
  { text: "Rest is not idleness.", by: "John Lubbock", source: "The Use of Life", themes: ["gentle"] },
];

/** Stable 32-bit hash (FNV-1a) of a string, for picking without Math.random. */
function hash(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The quotes with any of these themes (all of them when none are given). */
export function quotesFor(themes: QuoteTheme[] = []): ActionQuote[] {
  if (themes.length === 0) return ACTION_QUOTES;
  const pool = ACTION_QUOTES.filter((quote) => quote.themes.some((theme) => themes.includes(theme)));
  return pool.length > 0 ? pool : ACTION_QUOTES;
}

/**
 * One quote for a place and moment. The same `seed` always gives the same
 * quote (so a page doesn't change on refresh), and consecutive `turn`s walk
 * the pool in a shuffled order, so each pause today shows a different one.
 */
export function pickQuote(options: { themes?: QuoteTheme[]; seed: string; turn?: number }): ActionQuote {
  const pool = quotesFor(options.themes);
  const turn = Math.max(0, Math.floor(options.turn ?? 0));
  const start = hash(options.seed) % pool.length;
  // Step by a number coprime with the pool size: every quote once before any repeat.
  let step = (hash(`${options.seed}:step`) % (pool.length - 1 || 1)) + 1;
  while (gcd(step, pool.length) !== 1) step += 1;
  return pool[(start + turn * step) % pool.length] ?? ACTION_QUOTES[0]!;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** "Seneca, Letters to Lucilius" or just "Seneca". */
export function quoteCredit(quote: ActionQuote): string {
  return quote.source ? `${quote.by}, ${quote.source}` : quote.by;
}

/** Mini Josh's stage (src/lib/mini-me.ts) from which he reads as Drifting or worse. */
export const DRIFTING_STAGE = 1.75;

/**
 * The quote on Today's Mini Josh card: only once phone time has him drifting
 * (and not while a focus build runs). Changes each hour, steady within it.
 */
export function quoteWhenDrifting(input: {
  stage: number;
  focusBuilding: boolean;
  dayKey: string;
  hour: number;
}): ActionQuote | null {
  if (input.focusBuilding || input.stage < DRIFTING_STAGE) return null;
  return pickQuote({ themes: ["start", "focus", "discipline"], seed: `today:${input.dayKey}`, turn: input.hour });
}

/** The pause and lock screens: a new quote each time today, kinder on a low day. */
export function quoteForPause(input: { dayKey: string; pausesToday: number; lowDay: boolean }): ActionQuote {
  return input.lowDay
    ? pickQuote({ themes: ["gentle"], seed: `pause-low:${input.dayKey}`, turn: input.pausesToday })
    : pickQuote({
        themes: ["start", "focus", "discipline", "courage", "build", "growth"],
        seed: `pause:${input.dayKey}`,
        turn: input.pausesToday,
      });
}

/** The low-day card: one kind line for the day. */
export function quoteForLowDay(dayKey: string): ActionQuote {
  return pickQuote({ themes: ["gentle"], seed: `low:${dayKey}` });
}
