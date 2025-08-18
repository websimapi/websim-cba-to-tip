import { jsxDEV } from "react/jsx-dev-runtime";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { WebsimSocket, useQuery } from "@websim/use-query";
const room = new WebsimSocket();
function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [creator, setCreator] = useState(null);
  const [project, setProject] = useState(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [totalTipsReceived, setTotalTipsReceived] = useState(0);
  const [isPollingForTip, setIsPollingForTip] = useState(false);
  const [lastCheckedTipId, setLastCheckedTipId] = useState(null);
  const { data: leaderboard, loading: leaderboardLoading } = useQuery(
    room.query(`
            SELECT id, username, total_amount, tip_count, tip_history 
            FROM public.tip_leaderboard 
            ORDER BY total_amount DESC
        `)
  );
  const { data: tippedProjects, loading: projectsLoading } = useQuery(
    room.collection("tipped_projects")
  );
  useEffect(() => {
    async function initData() {
      const [user, proj, creat] = await Promise.all([
        window.websim.getCurrentUser(),
        window.websim.getCurrentProject(),
        window.websim.getCreator()
      ]);
      setCurrentUser(user);
      setProject(proj);
      setCreator(creat);
    }
    initData();
  }, []);
  useEffect(() => {
    if (leaderboard) {
      const total = leaderboard.reduce((sum, entry) => sum + (entry.total_amount || 0), 0);
      setTotalTipsReceived(total);
    }
  }, [leaderboard]);
  const pollForTipComments = async () => {
    if (!currentUser || !project) return;
    try {
      const response = await fetch(`/api/v1/projects/${project.id}/comments?only_tips=true&first=10`);
      const data = await response.json();
      if (data.comments && data.comments.data) {
        for (const commentData of data.comments.data) {
          const comment = commentData.comment;
          if (comment.author.id === currentUser.id && comment.card_data?.type === "tip_comment" && comment.card_data?.credits_spent && comment.id !== lastCheckedTipId) {
            console.log("Detected new tip from current user:", comment);
            setLastCheckedTipId(comment.id);
            await updateLeaderboard(comment);
            setIsPollingForTip(false);
            return true;
          }
        }
      }
    } catch (error) {
      console.error("Error polling for tip comments:", error);
    }
    return false;
  };
  useEffect(() => {
    let pollInterval;
    if (isPollingForTip) {
      console.log("Starting tip polling every 7 seconds...");
      pollInterval = setInterval(async () => {
        const foundTip = await pollForTipComments();
        if (foundTip) {
          clearInterval(pollInterval);
        }
      }, 7e3);
      pollForTipComments().then((foundTip) => {
        if (foundTip) {
          clearInterval(pollInterval);
        }
      });
    }
    return () => {
      if (pollInterval) {
        clearInterval(pollInterval);
      }
    };
  }, [isPollingForTip, currentUser, project, lastCheckedTipId]);
  useEffect(() => {
    const handleCommentCreated = async (data) => {
      const comment = data.comment;
      if (comment.card_data?.type === "tip_comment" && comment.card_data?.credits_spent) {
        await updateLeaderboard(comment);
      }
    };
    window.websim.addEventListener("comment:created", handleCommentCreated);
    return () => {
    };
  }, []);
  const updateLeaderboard = async (tipComment) => {
    const userId = tipComment.author.id;
    const username = tipComment.author.username;
    const tipAmount = tipComment.card_data.credits_spent;
    const existing = await room.collection("tip_leaderboard").filter({ id: userId }).getList();
    let currentEntry = existing[0];
    let newTotalAmount = tipAmount;
    let newTipCount = 1;
    let newTipHistory = [tipComment];
    if (currentEntry) {
      newTotalAmount = (currentEntry.total_amount || 0) + tipAmount;
      newTipCount = (currentEntry.tip_count || 0) + 1;
      newTipHistory = [...currentEntry.tip_history || [], tipComment];
    }
    await room.collection("tip_leaderboard").upsert({
      id: userId,
      username,
      total_amount: newTotalAmount,
      tip_count: newTipCount,
      tip_history: newTipHistory
    });
  };
  const handleTipClick = async () => {
    try {
      setIsPollingForTip(true);
      await window.websim.postComment({
        content: "Thanks for creating this tip redistribution system! \u{1F4B0}",
        credits: 50
      });
    } catch (error) {
      console.error("Failed to post tip:", error);
      setIsPollingForTip(false);
    }
  };
  const isCreator = currentUser && creator && currentUser.id === creator.id;
  const reVerifyAllProjects = async () => {
    if (!tippedProjects) return;
    console.log("Re-verifying all projects...");
    for (const project2 of tippedProjects) {
      try {
        const urlData = extractProjectIdFromUrl(project2.project_url);
        if (urlData) {
          await verifyProjectTips(urlData, project2.project_url);
        }
      } catch (error) {
        console.error(`Failed to re-verify ${project2.project_url}`, error);
      }
    }
    console.log("Re-verification complete.");
  };
  return /* @__PURE__ */ jsxDEV("div", { className: "min-h-screen p-4", children: /* @__PURE__ */ jsxDEV("div", { className: "max-w-6xl mx-auto", children: [
    /* @__PURE__ */ jsxDEV("header", { className: "text-center mb-12", children: [
      /* @__PURE__ */ jsxDEV("h1", { className: "text-6xl font-bold text-white mb-4", children: "CBA to Tip? \u{1F4B8}" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 193,
        columnNumber: 21
      }, this),
      /* @__PURE__ */ jsxDEV("p", { className: "text-xl text-white/80 mb-6 max-w-3xl mx-auto", children: "Can't Be Arsed to find users to tip? Tip me and I'll redistribute half the total to other projects. It's like tipping with extra steps, but automated! \u{1F916}" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 196,
        columnNumber: 21
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-6 inline-block animate-pulse-glow", children: [
        /* @__PURE__ */ jsxDEV("div", { className: "text-3xl text-white mb-2", children: "Total Tips Received" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 202,
          columnNumber: 25
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "text-5xl font-bold text-yellow-300", children: [
          totalTipsReceived,
          " credits"
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 203,
          columnNumber: 25
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "text-lg text-white/80 mt-2", children: [
          "Redistribution Amount: ",
          Math.floor(totalTipsReceived / 2),
          " credits"
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 204,
          columnNumber: 25
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 201,
        columnNumber: 21
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 192,
      columnNumber: 17
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "grid md:grid-cols-2 gap-8 mb-12", children: [
      /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 tip-card", children: [
        /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white mb-6", children: "\u{1F4B0} Tip Me!" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 212,
          columnNumber: 25
        }, this),
        /* @__PURE__ */ jsxDEV("p", { className: "text-white/80 mb-6", children: "Any tips you send will be automatically redistributed. Half of all received tips gets sent to other projects in the community." }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 213,
          columnNumber: 25
        }, this),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: handleTipClick,
            disabled: isPollingForTip,
            className: `w-full font-bold py-4 px-8 rounded-xl transition-all duration-300 transform hover:scale-105 ${isPollingForTip ? "bg-gray-600 text-white/80 cursor-not-allowed" : "bg-gradient-to-r from-yellow-400 to-orange-500 text-white hover:from-yellow-500 hover:to-orange-600"}`,
            children: isPollingForTip ? "Processing Tip... \u23F3" : "Tip Now! \u26A1"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 217,
            columnNumber: 25
          },
          this
        ),
        isPollingForTip && /* @__PURE__ */ jsxDEV("p", { className: "text-white/60 text-sm mt-2 text-center", children: "Checking for your tip every 7 seconds..." }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 229,
          columnNumber: 29
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 211,
        columnNumber: 21
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 tip-card", children: [
        /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white mb-6", children: "\u{1F3C6} How It Works" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 236,
          columnNumber: 25
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "space-y-4 text-white/80", children: [
          /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center text-sm font-bold mr-4", children: "1" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 239,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { children: "You tip any amount to this project" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 240,
              columnNumber: 33
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 238,
            columnNumber: 29
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "w-8 h-8 bg-green-500 rounded-full flex items-center justify-center text-sm font-bold mr-4", children: "2" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 243,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { children: "Your tip gets added to the leaderboard" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 244,
              columnNumber: 33
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 242,
            columnNumber: 29
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "w-8 h-8 bg-purple-500 rounded-full flex items-center justify-center text-sm font-bold mr-4", children: "3" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 247,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { children: "Half of total tips get redistributed to other projects" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 248,
              columnNumber: 33
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 246,
            columnNumber: 29
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 237,
          columnNumber: 25
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 235,
        columnNumber: 21
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 210,
      columnNumber: 17
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 mb-8", children: [
      /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white mb-6", children: "\u{1F3C6} Tip Leaderboard" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 256,
        columnNumber: 21
      }, this),
      leaderboardLoading ? /* @__PURE__ */ jsxDEV("div", { className: "text-white/80", children: "Loading leaderboard..." }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 258,
        columnNumber: 25
      }, this) : leaderboard && leaderboard.length > 0 ? /* @__PURE__ */ jsxDEV("div", { className: "space-y-4", children: leaderboard.map((entry, index) => /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 rounded-xl p-4 flex items-center justify-between", children: [
        /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
          /* @__PURE__ */ jsxDEV("div", { className: "text-2xl font-bold text-yellow-400 mr-4", children: [
            "#",
            index + 1
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 264,
            columnNumber: 41
          }, this),
          /* @__PURE__ */ jsxDEV(
            "img",
            {
              src: `https://images.websim.com/avatar/${entry.username}`,
              alt: entry.username,
              className: "w-10 h-10 rounded-full mr-4"
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 267,
              columnNumber: 41
            },
            this
          ),
          /* @__PURE__ */ jsxDEV("div", { children: [
            /* @__PURE__ */ jsxDEV("div", { className: "text-white font-semibold", children: [
              "@",
              entry.username
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 273,
              columnNumber: 45
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-white/60 text-sm", children: [
              entry.tip_count,
              " tips"
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 274,
              columnNumber: 45
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 272,
            columnNumber: 41
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 263,
          columnNumber: 37
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "text-right", children: [
          /* @__PURE__ */ jsxDEV("div", { className: "text-2xl font-bold text-green-400", children: entry.total_amount }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 278,
            columnNumber: 41
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "text-white/60 text-sm", children: "credits" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 279,
            columnNumber: 41
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 277,
          columnNumber: 37
        }, this)
      ] }, entry.id, true, {
        fileName: "<stdin>",
        lineNumber: 262,
        columnNumber: 33
      }, this)) }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 260,
        columnNumber: 25
      }, this) : /* @__PURE__ */ jsxDEV("div", { className: "text-white/80 text-center py-12", children: "No tips yet! Be the first to tip and claim the top spot! \u{1F680}" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 285,
        columnNumber: 25
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 255,
      columnNumber: 17
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 mb-8", children: [
      /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white mb-6", children: "\u{1F3AF} Tipped Projects" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 293,
        columnNumber: 21
      }, this),
      /* @__PURE__ */ jsxDEV("p", { className: "text-white/80 mb-6", children: "Projects that have been verified to receive tips from this redistribution system." }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 294,
        columnNumber: 21
      }, this),
      projectsLoading ? /* @__PURE__ */ jsxDEV("div", { className: "text-white/80", children: "Loading tipped projects..." }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 298,
        columnNumber: 25
      }, this) : tippedProjects && tippedProjects.length > 0 ? /* @__PURE__ */ jsxDEV("div", { className: "space-y-4", children: tippedProjects.filter((project2) => project2.verification_status === "verified").sort((a, b) => new Date(b.metadata?.latest_tip_timestamp || 0) - new Date(a.metadata?.latest_tip_timestamp || 0)).map((project2) => /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 rounded-xl p-6", children: /* @__PURE__ */ jsxDEV("div", { className: "flex items-start gap-4", children: [
        project2.metadata?.project_thumbnail && /* @__PURE__ */ jsxDEV(
          "img",
          {
            src: project2.metadata.project_thumbnail,
            alt: project2.metadata?.project_title || "Project thumbnail",
            className: "w-20 h-20 rounded-lg object-cover flex-shrink-0"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 308,
            columnNumber: 45
          },
          this
        ),
        /* @__PURE__ */ jsxDEV("div", { className: "flex-1 min-w-0", children: [
          /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-start mb-4", children: [
            /* @__PURE__ */ jsxDEV(
              "a",
              {
                href: project2.project_url,
                target: "_blank",
                rel: "noopener noreferrer",
                className: "text-blue-300 hover:text-blue-200 font-semibold text-lg group",
                children: [
                  project2.metadata?.project_title || "Untitled Project",
                  " ",
                  /* @__PURE__ */ jsxDEV("span", { className: "inline-block transition-transform group-hover:translate-x-1", children: "\u2192" }, void 0, false, {
                    fileName: "<stdin>",
                    lineNumber: 322,
                    columnNumber: 109
                  }, this)
                ]
              },
              void 0,
              true,
              {
                fileName: "<stdin>",
                lineNumber: 316,
                columnNumber: 49
              },
              this
            ),
            /* @__PURE__ */ jsxDEV("div", { className: "text-right", children: [
              /* @__PURE__ */ jsxDEV("div", { className: "text-2xl font-bold text-green-400", children: project2.verified_amount || 0 }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 325,
                columnNumber: 53
              }, this),
              /* @__PURE__ */ jsxDEV("div", { className: "text-white/60 text-sm", children: "credits tipped" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 326,
                columnNumber: 53
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 324,
              columnNumber: 49
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 315,
            columnNumber: 45
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-center text-sm text-white/60", children: [
            /* @__PURE__ */ jsxDEV("div", { children: [
              "Tips Sent: ",
              project2.metadata?.tip_comments?.length || 0
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 330,
              columnNumber: 49
            }, this),
            project2.metadata?.latest_tip_timestamp && /* @__PURE__ */ jsxDEV("div", { children: [
              "Latest Tip: ",
              new Date(project2.metadata.latest_tip_timestamp).toLocaleString()
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 334,
              columnNumber: 53
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 329,
            columnNumber: 45
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 314,
          columnNumber: 41
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 306,
        columnNumber: 37
      }, this) }, project2.id, false, {
        fileName: "<stdin>",
        lineNumber: 305,
        columnNumber: 33
      }, this)) }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 300,
        columnNumber: 25
      }, this) : /* @__PURE__ */ jsxDEV("div", { className: "text-white/80 text-center py-8", children: "No verified tipped projects yet." }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 345,
        columnNumber: 25
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 292,
      columnNumber: 17
    }, this),
    isCreator && /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8", children: [
      /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-center mb-6", children: [
        /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white", children: "\u2699\uFE0F Admin Panel" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 355,
          columnNumber: 29
        }, this),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: () => setShowAdmin(!showAdmin),
            className: "bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors",
            children: [
              showAdmin ? "Hide" : "Show",
              " Admin"
            ]
          },
          void 0,
          true,
          {
            fileName: "<stdin>",
            lineNumber: 356,
            columnNumber: 29
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 354,
        columnNumber: 25
      }, this),
      showAdmin && /* @__PURE__ */ jsxDEV(AdminPanel, { tippedProjects, reVerifyAllProjects }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 364,
        columnNumber: 39
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 353,
      columnNumber: 21
    }, this)
  ] }, void 0, true, {
    fileName: "<stdin>",
    lineNumber: 191,
    columnNumber: 13
  }, this) }, void 0, false, {
    fileName: "<stdin>",
    lineNumber: 190,
    columnNumber: 9
  }, this);
}
function AdminPanel({ tippedProjects, reVerifyAllProjects }) {
  const [newProjectUrl, setNewProjectUrl] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const addTippedProject = async () => {
    if (!newProjectUrl) return;
    setIsVerifying(true);
    try {
      const urlData = extractProjectIdFromUrl2(newProjectUrl);
      if (!urlData) {
        alert("Invalid project URL format. Use a valid WebSim project URL.");
        setIsVerifying(false);
        return;
      }
      let projectId = urlData.id;
      if (urlData.type === "slug" || urlData.type === "profile") {
        const slugResponse = await fetch(`/api/v1/users/${urlData.username}/slugs/${urlData.slug}`);
        if (!slugResponse.ok) {
          alert("Could not find project from slug URL");
          setIsVerifying(false);
          return;
        }
        const slugData = await slugResponse.json();
        projectId = slugData.project.id;
      }
      const existing = await room.collection("tipped_projects").filter({ project_id: projectId }).getList();
      if (existing.length > 0) {
        alert("This project has already been added.");
        setIsVerifying(false);
        return;
      }
      await room.collection("tipped_projects").insert({
        project_url: newProjectUrl,
        project_id: projectId,
        verified_amount: 0,
        verification_status: "pending",
        metadata: {
          url_type: urlData.type,
          ...urlData.username && { username: urlData.username },
          ...urlData.slug && { slug: urlData.slug },
          ...urlData.version && { version: urlData.version }
        }
      });
      await verifyProjectTips2(urlData, newProjectUrl);
      setNewProjectUrl("");
    } catch (error) {
      console.error("Failed to add project:", error);
      alert("Failed to add project: " + error.message);
    } finally {
      setIsVerifying(false);
    }
  };
  const extractProjectIdFromUrl2 = (url) => {
    try {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname;
      const projectMatch = pathname.match(/^\/p\/([a-z0-9_-]{20})(?:\/(\d+))?$/);
      if (projectMatch) {
        return {
          type: "project",
          id: projectMatch[1],
          version: projectMatch[2] ? parseInt(projectMatch[2], 10) : null
        };
      }
      const slugMatch = pathname.match(/^\/@([a-zA-Z0-9_]{3,32})\/([a-zA-Z0-9-]{3,50})(?:\/(\d+))?$/);
      if (slugMatch) {
        return {
          type: "slug",
          username: slugMatch[1],
          slug: slugMatch[2],
          version: slugMatch[3] ? parseInt(slugMatch[3], 10) : null
        };
      }
      const profileMatch = pathname.match(/^\/@([a-zA-Z0-9_]{3,32})$/);
      if (profileMatch) {
        return {
          type: "profile",
          username: profileMatch[1],
          slug: "profile"
          // Assuming 'profile' is the slug for profile projects. This may need adjustment.
        };
      }
      return null;
    } catch (e) {
      console.error("Invalid URL:", url, e);
      return null;
    }
  };
  const verifyProjectTips2 = async (urlData, projectUrl) => {
    try {
      const creator = await window.websim.getCreator();
      if (!creator) throw new Error("Could not get creator info.");
      let projectId;
      if (urlData.type === "slug" || urlData.type === "profile") {
        const endpoint = `/api/v1/users/${urlData.username}/slugs/${urlData.slug}`;
        const slugResponse = await fetch(endpoint);
        if (!slugResponse.ok) throw new Error(`Failed to fetch project from slug URL: ${endpoint}`);
        const slugData = await slugResponse.json();
        projectId = slugData.project.id;
      } else {
        projectId = urlData.id;
      }
      const projectResponse = await fetch(`/api/v1/projects/${projectId}`);
      if (!projectResponse.ok) throw new Error(`Failed to fetch project details for ${projectId}`);
      const projectData = await projectResponse.json();
      const commentsResponse = await fetch(`/api/v1/projects/${projectId}/comments?only_tips=true&sort_by=created_at&sort_order=desc`);
      if (!commentsResponse.ok) throw new Error(`Failed to fetch comments for ${projectId}`);
      const commentsData = await commentsResponse.json();
      let totalVerifiedTips = 0;
      const creatorTips = [];
      let latestTipTimestamp = null;
      if (commentsData.comments && commentsData.comments.data) {
        for (const { comment } of commentsData.comments.data) {
          if (comment.author.id === creator.id && comment.card_data?.type === "tip_comment") {
            totalVerifiedTips += comment.card_data.credits_spent;
            creatorTips.push(comment);
            const tipTime = new Date(comment.created_at);
            if (!latestTipTimestamp || tipTime > new Date(latestTipTimestamp)) {
              latestTipTimestamp = comment.created_at;
            }
          }
        }
      }
      const existingProjects = await room.collection("tipped_projects").filter({ project_id: projectId }).getList();
      if (existingProjects.length > 0) {
        await room.collection("tipped_projects").update(existingProjects[0].id, {
          verified_amount: totalVerifiedTips,
          verification_status: "verified",
          metadata: {
            ...existingProjects[0].metadata || {},
            tip_comments: creatorTips,
            last_verified: (/* @__PURE__ */ new Date()).toISOString(),
            latest_tip_timestamp: latestTipTimestamp,
            project_title: projectData.project?.title || "Untitled Project",
            project_thumbnail: projectData.project?.thumbnail?.url || projectData.project_revision?.current_screenshot_url || null
          }
        });
      }
    } catch (error) {
      console.error(`Failed to verify tips for ${projectUrl}:`, error);
      const existingProjects = await room.collection("tipped_projects").filter({ project_url: projectUrl }).getList();
      if (existingProjects.length > 0) {
        await room.collection("tipped_projects").update(existingProjects[0].id, {
          verification_status: "failed",
          metadata: { ...existingProjects[0].metadata || {}, error: error.message, last_verified: (/* @__PURE__ */ new Date()).toISOString() }
        });
      }
    }
  };
  return /* @__PURE__ */ jsxDEV("div", { className: "space-y-6", children: [
    /* @__PURE__ */ jsxDEV("div", { children: [
      /* @__PURE__ */ jsxDEV("h3", { className: "text-xl font-semibold text-white mb-4", children: "Add Tipped Project" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 548,
        columnNumber: 17
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "flex flex-col sm:flex-row gap-4", children: [
        /* @__PURE__ */ jsxDEV(
          "input",
          {
            type: "text",
            value: newProjectUrl,
            onChange: (e) => setNewProjectUrl(e.target.value),
            placeholder: "https://websim.com/p/...",
            className: "flex-1 bg-white/10 border border-white/20 rounded-lg px-4 py-2 text-white placeholder-white/50"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 550,
            columnNumber: 21
          },
          this
        ),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: addTippedProject,
            disabled: isVerifying,
            className: "bg-green-600 text-white px-6 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed",
            children: isVerifying ? "Verifying..." : "Add & Verify"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 557,
            columnNumber: 21
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 549,
        columnNumber: 17
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 547,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { children: [
      /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-center mb-4", children: [
        /* @__PURE__ */ jsxDEV("h3", { className: "text-xl font-semibold text-white", children: "Tipped Projects" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 569,
          columnNumber: 21
        }, this),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: reVerifyAllProjects,
            className: "bg-indigo-600 text-white px-4 py-2 text-sm rounded-lg hover:bg-indigo-700",
            children: "Re-Verify All"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 570,
            columnNumber: 21
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 568,
        columnNumber: 18
      }, this),
      tippedProjects && tippedProjects.length > 0 ? /* @__PURE__ */ jsxDEV("div", { className: "space-y-4", children: tippedProjects.map((project) => /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 rounded-lg p-4", children: [
        /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-start mb-2", children: [
          /* @__PURE__ */ jsxDEV(
            "a",
            {
              href: project.project_url,
              target: "_blank",
              rel: "noopener noreferrer",
              className: "text-blue-300 hover:text-blue-200 truncate max-w-md",
              children: project.project_url
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 582,
              columnNumber: 37
            },
            this
          ),
          /* @__PURE__ */ jsxDEV("span", { className: `px-2 py-1 rounded text-xs ${project.verification_status === "verified" ? "bg-green-600" : project.verification_status === "failed" ? "bg-red-600" : "bg-yellow-600"}`, children: project.verification_status }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 590,
            columnNumber: 37
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 581,
          columnNumber: 33
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "text-white/80", children: [
          "Verified Tips: ",
          /* @__PURE__ */ jsxDEV("span", { className: "font-semibold text-green-300", children: [
            project.verified_amount || 0,
            " credits"
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 599,
            columnNumber: 52
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 598,
          columnNumber: 33
        }, this)
      ] }, project.id, true, {
        fileName: "<stdin>",
        lineNumber: 580,
        columnNumber: 29
      }, this)) }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 578,
        columnNumber: 21
      }, this) : /* @__PURE__ */ jsxDEV("div", { className: "text-white/60", children: "No tipped projects added yet." }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 605,
        columnNumber: 21
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 567,
      columnNumber: 13
    }, this)
  ] }, void 0, true, {
    fileName: "<stdin>",
    lineNumber: 546,
    columnNumber: 9
  }, this);
}
const root = createRoot(document.getElementById("root"));
root.render(/* @__PURE__ */ jsxDEV(App, {}, void 0, false, {
  fileName: "<stdin>",
  lineNumber: 613,
  columnNumber: 13
}));
